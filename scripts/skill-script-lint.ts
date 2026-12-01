#!/usr/bin/env node
/**
 * Script lint for the `.ts` files under `skills/<name>/scripts/`, mirroring the SkillEvaluator script-lint checks
 * the repo cleared when its helper scripts were Python, so a new skill cannot bring a finding back.
 * `validate-skills.ts` calls `scriptLintErrors()` for every skill, so `pnpm validate:skills` fails
 * on a script under `scripts/` (subfolders included) that does not parse, or that:
 *
 * 1. Has no function definitions (a flat script).
 * 2. Nests control flow deeper than `MAX_NESTING` levels (if, for, while, do, try, switch).
 * 3. Has a numeric literal outside a top-level `UPPER_CASE` constant, other than 0, 1, 2 and -1.
 *    The evaluator flags every literal outside those four, including the right-hand side of a
 *    named constant, so this rule enforces the repo's decision (name the number) rather than the
 *    evaluator's exact result.
 * 4. Is a command-line entry point (it reads `process.argv`) with no `#!` shebang line.
 * 5. Is a command-line entry point that shows no sign of input validation (a `process.argv`
 *    length check, an argument parser, or a thrown error).
 *
 * A script listed under `script_lint_exempt` in `scripts/validate_skills.config.json`, with its
 * reason, is skipped. The list holds what the evaluator never linted because it was JavaScript
 * (the Slides request builders, whose literals are layout geometry) and the Python-semantics
 * support libraries ported alongside the former Python scripts (calendar arithmetic, an argparse
 * clone), which are intrinsic arithmetic rather than tunable numbers.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import ts from 'typescript';

const MAX_NESTING = 6;
const SAFE_NUMBERS = new Set([0, 1, 2, -1]);
const VALIDATION_MARKERS = [
  'process.argv.length',
  'argv.length',
  'parseArgs',
  'throw ',
  'usage:',
  'Usage:',
];

function isNesting(node: ts.Node): boolean {
  return (
    ts.isIfStatement(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node) ||
    ts.isTryStatement(node) ||
    ts.isSwitchStatement(node)
  );
}

function isFunctionLike(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

function nestingDepth(root: ts.Node): number {
  let deepest = 0;
  const walk = (node: ts.Node, depth: number): void => {
    let next = depth;
    if (isNesting(node)) {
      next += 1;
      deepest = Math.max(deepest, next);
    }
    ts.forEachChild(node, (child) => walk(child, next));
  };
  walk(root, 0);
  return deepest;
}

function isConstantName(name: ts.BindingName): boolean {
  return ts.isIdentifier(name) && name.text === name.text.toUpperCase() && /[A-Z]/.test(name.text);
}

function isNamedConstant(statement: ts.Statement): boolean {
  return (
    ts.isVariableStatement(statement) &&
    statement.declarationList.declarations.every(
      (declaration) => isConstantName(declaration.name) && declaration.initializer !== undefined
    )
  );
}

function looseNumbers(source: ts.SourceFile): number[] {
  const loose: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return;
    if (ts.isNumericLiteral(node) && !SAFE_NUMBERS.has(Number(node.text))) {
      loose.push(Number(node.text));
    }
    ts.forEachChild(node, visit);
  };
  for (const statement of source.statements) {
    if (!isNamedConstant(statement)) visit(statement);
  }
  return loose;
}

function hasFunction(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (isFunctionLike(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function scriptFiles(scriptsDir: string): string[] {
  return readdirSync(scriptsDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ts$/.test(entry.name) && !/\.d\.ts$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

export function scriptLintErrors(
  skillDir: string,
  skillPath: string,
  exempt: Readonly<Record<string, string>> = {}
): string[] {
  const errors: string[] = [];
  const scriptsDir = join(skillPath, 'scripts');
  let files: string[];
  try {
    files = scriptFiles(scriptsDir);
  } catch {
    return errors;
  }
  for (const file of files) {
    const inSkill = relative(skillPath, file).split(sep).join('/');
    if (`${skillDir}/${inSkill}` in exempt) continue;
    const rel = `[${skillDir}] ${inSkill}`;
    const text = readFileSync(file, 'utf8');
    const syntax = ts.transpileModule(text, {
      reportDiagnostics: true,
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ESNext },
    }).diagnostics;
    if (syntax && syntax.length > 0) {
      const message = ts.flattenDiagnosticMessageText(syntax[0]?.messageText ?? '', ' ');
      errors.push(`${rel} does not parse (${message}); fix the syntax`);
      continue;
    }
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true);
    if (!hasFunction(source)) {
      errors.push(`${rel} has no function definitions; wrap its logic in functions`);
    }
    const depth = nestingDepth(source);
    if (depth > MAX_NESTING) {
      errors.push(
        `${rel} nests control flow ${depth} levels deep (limit ${MAX_NESTING}); ` +
          'split it into smaller functions'
      );
    }
    const loose = looseNumbers(source);
    if (loose.length > 0) {
      const shown = [...new Set(loose)]
        .sort((a, b) => a - b)
        .slice(0, 5)
        .join(', ');
      errors.push(
        `${rel} has numeric literals outside a named constant (${shown}); ` +
          'give each an UPPER_CASE top-level name (0, 1, 2 and -1 are exempt)'
      );
    }
    if (!text.includes('process.argv')) continue;
    if (!text.startsWith('#!')) {
      errors.push(`${rel} has no shebang line; start it with #!/usr/bin/env node`);
    }
    if (!VALIDATION_MARKERS.some((marker) => text.includes(marker))) {
      errors.push(
        `${rel} shows no input validation; check its arguments (a process.argv length ` +
          'check, an argument parser, or throw a descriptive error)'
      );
    }
  }
  return errors;
}
