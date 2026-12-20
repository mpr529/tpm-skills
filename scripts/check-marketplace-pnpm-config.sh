#!/usr/bin/env bash
# Runs in checks / marketplace-sync-install before any pnpm, beside the git SSH key and the
# Artifactory login, against Workiva/ai-marketplace's unpinned master. pnpm and the hook of their
# one config dependency run there, so this fails closed on anything that could make pnpm fetch or
# run other code:
# - pnpm-workspace.yaml: ASCII only, plain block-style top-level keys on ALLOWED_KEYS (so no
#   pnpmfile:), and exactly one configDependencies entry, @workiva/pnpm-plugin-config with a version
#   and an optional +<integrity> (no link:, file:, or other source). Flow style, ? keys, anchors,
#   aliases, tags, quoted keys, tabs, and any line it cannot classify fail.
# - pnpm-lock.yaml: every line that mentions resolution or tarball, in any case or quoting, is the
#   one-line `resolution: {integrity: sha512-...}`, optionally with a tarball on ARTIFACTORY_NPM_PREFIX.
# - No .npmrc anywhere in the checkout, and no root .pnpmfile.* or pnpmfile.*.
# It checks the plugin version's shape, not its value: the accepted risk is a malicious plugin
# version published to Artifactory. A new top-level key in their workspace file fails until it is
# added to ALLOWED_KEYS with a test in scripts/marketplace-pnpm-guard.test.ts. The job does not pass
# --config.ignore-pnpmfile=true: that drops the plugin's hooks, and the frozen install then fails.
set -euo pipefail
export LC_ALL=C

ARTIFACTORY_NPM_PREFIX="https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/"
ALLOWED_KEYS="configDependencies packages catalog catalogs overrides minimumReleaseAge minimumReleaseAgeExclude minimumReleaseAgeStrict allowBuilds onlyBuiltDependencies ignoredBuiltDependencies neverBuiltDependencies patchedDependencies packageExtensions peerDependencyRules autoInstallPeers strictPeerDependencies"

dir="${1:?usage: check-marketplace-pnpm-config.sh <ai-marketplace-checkout>}"
workspace="$dir/pnpm-workspace.yaml"
failed=0

fail() {
  echo "::error::$1" >&2
  failed=1
}

if [ ! -f "$workspace" ]; then
  fail "$workspace is missing; cannot check its pnpm config dependencies"
  exit 1
fi

for pnpmfile in "$dir"/.pnpmfile.* "$dir"/pnpmfile.*; do
  if [ -e "$pnpmfile" ] || [ -L "$pnpmfile" ]; then
    fail "$(basename "$pnpmfile") exists in the ai-marketplace checkout; pnpm would run it beside the credentials"
  fi
done

npmrcs="$(find "$dir" -path "$dir/.git" -prune -o -name '.npmrc' -print)" || fail "cannot search the checkout for .npmrc files"
if [ -n "$npmrcs" ]; then
  fail ".npmrc in the ai-marketplace checkout: $(printf '%s\n' "$npmrcs" | sed "s#^$dir/##" | tr '\n' ' '); pnpm reads its registry, so it could fetch @workiva/pnpm-plugin-config or another dependency from another host and run that code beside the credentials"
fi

content="$(mktemp)"
lock_content="$(mktemp)"
trap 'rm -f "$content" "$lock_content"' EXIT

# pnpm's YAML parser drops a leading BOM and reads CRLF as one line end, so the line-based
# checks must too. Only a CR directly before the LF is removed: a CR anywhere else stays,
# fails the control-character check, and cannot split a line for pnpm but not for us.
cr="$(printf '\r')"
normalize() {
  if [ "$(head -c 3 "$1" | od -An -tx1 | tr -d ' \n')" = "efbbbf" ]; then
    tail -c +4 "$1" | sed "s/${cr}\$//" >"$2"
  else
    sed "s/${cr}\$//" "$1" >"$2"
  fi
}
normalize "$workspace" "$content"

if grep -an '[^[:print:]]' "$content" >/dev/null; then
  fail "pnpm-workspace.yaml has a tab, control character or non-ASCII byte on line(s) $(grep -an '[^[:print:]]' "$content" | cut -d: -f1 | tr '\n' ' ')and cannot be checked"
fi

awk -v allowed="$ALLOWED_KEYS" '
function bad(msg) {
  print "::error::pnpm-workspace.yaml line " NR ": " msg > "/dev/stderr"
  failed = 1
}
BEGIN {
  sq = "\047"
  n = split(allowed, list, " ")
  for (i = 1; i <= n; i++) ok_key[list[i]] = 1
  version = "[0-9][0-9A-Za-z.+/=_-]*"
  plugin = "@workiva/pnpm-plugin-config"
  entry_sq = "^  " sq plugin sq ":[[:space:]]+(" version "|" sq version sq "|\"" version "\")([[:space:]]+#.*)?$"
  entry_dq = "^  \"" plugin "\":[[:space:]]+(" version "|" sq version sq "|\"" version "\")([[:space:]]+#.*)?$"
  mode = ""
}
/^[[:space:]]*$/ { next }
/^[[:space:]]*#/ { next }
/^[^[:space:]]/ {
  if ($0 ~ /^-([[:space:]]|$)/) {
    if (mode != "block") bad("a list item outside a block key it can belong to")
    next
  }
  if ($0 !~ /^[A-Za-z][A-Za-z0-9]*:([[:space:]]|$)/) {
    bad("cannot classify this line (flow style, ? key, anchor, alias, tag, quoted key, document marker, or other): " $0)
    mode = "unknown"
    next
  }
  key = $0
  sub(/:.*/, "", key)
  rest = substr($0, length(key) + 2)
  if (!(key in ok_key)) {
    bad("top-level key " key " is not on the allowlist in check-marketplace-pnpm-config.sh")
  }
  if (key in seen) bad("duplicate top-level key " key)
  seen[key] = 1
  if (rest ~ /^[[:space:]]*(#.*)?$/) {
    mode = (key == "configDependencies") ? "cfg" : "block"
  } else if (key != "configDependencies" && rest ~ /^[[:space:]]+[A-Za-z0-9]/) {
    mode = "inline"
  } else {
    bad("the value of " key " is not a plain block mapping or a plain scalar: " $0)
    mode = "unknown"
  }
  next
}
{
  if (mode == "") { bad("the first content line is indented"); mode = "unknown"; next }
  if (mode == "unknown") next
  if (mode == "inline") { bad("an indented line follows a plain scalar value and cannot be classified: " $0); next }
  if (mode == "cfg") {
    if ($0 ~ entry_sq || $0 ~ entry_dq) {
      if (plugin_seen) bad("configDependencies lists @workiva/pnpm-plugin-config twice")
      plugin_seen = 1
    } else {
      bad("configDependencies may only list " plugin " with a version, optionally followed by +<integrity>: " $0)
    }
  }
}
END { exit failed }
' "$content" || failed=1

lockfile="$dir/pnpm-lock.yaml"
if [ -e "$lockfile" ] || [ -L "$lockfile" ]; then
  if [ ! -f "$lockfile" ]; then
    fail "pnpm-lock.yaml is not a regular file; cannot check where pnpm would fetch config dependencies from"
  elif ! normalize "$lockfile" "$lock_content"; then
    fail "pnpm-lock.yaml cannot be read, so it cannot be checked"
  elif grep -an '[^[:print:]]\|\\' "$lock_content" >/dev/null; then
    fail "pnpm-lock.yaml has a tab, control character (including a CR that is not part of a CRLF line end), non-ASCII byte or backslash on line(s) $(grep -an '[^[:print:]]\|\\' "$lock_content" | cut -d: -f1 | tr '\n' ' ')and cannot be checked"
  else
    awk -v prefix="$ARTIFACTORY_NPM_PREFIX" '
    BEGIN {
      sri = "sha512-[A-Za-z0-9+/=]+"
      pattern = prefix
      gsub(/[.]/, "[.]", pattern)
      canonical = "^    resolution: \\{integrity: " sri "(, tarball: " pattern "[A-Za-z0-9@._~+/-]+)?\\}$"
    }
    function bad(why) {
      print "::error::pnpm-lock.yaml line " NR ": " why ": " $0 > "/dev/stderr"
      failed = 1
    }
    tolower($0) ~ /tarball|resolution/ {
      if ($0 !~ canonical || $0 ~ /[.][.]/) {
        bad("a line that mentions resolution or tarball must be a single-line {integrity: sha512-...} resolution with an optional tarball under " prefix)
      }
    }
    {
      line = $0
      if (gsub(/\047/, "", line) % 2 == 1 || gsub(/"/, "", line) % 2 == 1) {
        bad("an odd number of quote characters, so the quoting cannot be classified")
        next
      }
      line = $0
      gsub(/\047[^\047]*\047/, "", line)
      gsub(/"[^"]*"/, "", line)
      if (line ~ /^[[:space:]-]*[?]([[:space:]]|$)/) bad("a ? explicit key")
      if (line ~ /(^|[[:space:]]|[{,]|[[])[&*!][^[:space:]]/) bad("an anchor, alias or tag")
    }
    END { exit failed }
    ' "$lock_content" || failed=1
  fi
fi

exit "$failed"
