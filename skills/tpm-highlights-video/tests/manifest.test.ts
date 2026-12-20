import assert from 'node:assert/strict';
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { isRecord, parseJson } from '../../../scripts/test-json.ts';
import { ManifestError, RenderError, SCHEMA_VERSION } from '../scripts/core.ts';
import {
  clipSpan,
  clipToDict,
  guardExistingOutput,
  loadManifest,
  manifestToDict,
  pillLabel,
  type Probe,
  resolveOutputDir,
  slugify,
} from '../scripts/manifest.ts';
import type { JsonObject } from '../scripts/text_format.ts';
import { clipAt, ClipFixture, goodManifest, info, tempDir, thrown } from './assemble_fixtures.ts';

describe('manifest validation', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  test('every defect is reported in one run', () => {
    const raw = {
      title: '',
      date: '10/09/2026',
      theme: 'neon',
      music: 5,
      clips: [{ file: '', created_by: '', about: '' }, 'nope'],
    };
    const joined = fx.validate(raw).errors.join('\n');
    for (const needle of [
      'title is required',
      'date must be YYYY-MM-DD',
      'theme must be one of light, dark',
      'music must be true or false',
      'created_by is required',
      'about is required',
      'file is required',
      'clip 2: each clip must be an object',
    ]) {
      assert.ok(joined.includes(needle), needle);
    }
  });

  test('empty clip list is rejected', () => {
    assert.ok(fx.validate(goodManifest([])).errors.includes('at least one clip is required'));
  });

  test('missing and unsupported files are rejected', () => {
    const text = path.join(fx.root, 'notes.txt');
    writeFileSync(text, 'x');
    const { errors } = fx.validate(goodManifest([path.join(fx.root, 'gone.mp4'), text]));
    assert.ok(errors.some((e) => e.includes('file not found')));
    assert.ok(errors.some((e) => e.includes('unsupported file type .txt')));
  });

  test('relative clip paths resolve against the manifest dir', () => {
    const { manifest, errors } = fx.validate(goodManifest(['a.mp4', 'b.mov']));
    assert.deepEqual(errors, []);
    assert.equal(manifest.clips[0]?.file, realpathSync(path.join(fx.root, 'a.mp4')));
  });

  test('clip paths cannot leave the manifest directory', () => {
    const outside = `${fx.root}-outside`;
    mkdirSync(outside);
    try {
      const secret = path.join(outside, 'secret.mp4');
      writeFileSync(secret, 'x');
      const second = fx.clips[1] ?? '';
      const escaped = fx.validate(
        goodManifest([path.join('..', path.basename(outside), 'secret.mp4'), second])
      ).errors;
      assert.ok(escaped.some((e) => e.includes('manifest directory')));
      const absolute = fx.validate(goodManifest([secret, second])).errors;
      assert.ok(absolute.some((e) => e.includes('manifest directory')));
      const link = path.join(fx.root, 'linked.mp4');
      symlinkSync(secret, link);
      const linked = fx.validate(goodManifest([link, second])).errors;
      assert.ok(linked.some((e) => e.includes('manifest directory')));
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test('more than twelve clips is rejected', () => {
    const files = Array.from({ length: 13 }, (_, index) => {
      const file = path.join(fx.root, `extra-${index}.mp4`);
      writeFileSync(file, 'x');
      return file;
    });
    assert.ok(fx.validate(goodManifest(files)).errors.some((e) => e.includes('at most 12')));
  });

  test('a short about line is its own pill', () => {
    const manifest = fx.manifest();
    const clip = manifest.clips[0];
    assert.ok(clip);
    assert.equal(pillLabel(clip), 'Clip 0 walkthrough');
    assert.ok(!('pill' in clipToDict(clip)));
  });

  test('an about line too long for a pill needs a pill label', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['about'] = 'Row labels column configuration in Data Transformation';
    const { errors } = fx.validate(raw);
    assert.equal(errors.length, 1);
    assert.ok(
      errors[0]?.includes('clip 2: about is 54 characters, too long for its title-card pill')
    );
    assert.ok(errors[0]?.includes('pill label of 30 characters or fewer'));
  });

  test('a pill label replaces the about line on the title card', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['about'] = 'Row labels column configuration in Data Transformation';
    clipAt(raw, 1)['pill'] = '  Row labels   column config ';
    const { manifest, errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const clip = manifest.clips[1];
    assert.ok(clip);
    assert.equal(pillLabel(clip), 'Row labels column config');
    assert.equal(clipToDict(clip)['pill'], 'Row labels column config');
  });

  test('a pill label over the limit is rejected', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['pill'] = 'Data Transformation row labels column';
    assert.deepEqual(fx.validate(raw).errors, [
      'clip 1: pill is 37 characters; the title-card pill holds 30 (ask for a shorter label)',
    ]);
  });

  test('a short clip cannot fit the lower third', () => {
    const { errors } = fx.validate(goodManifest(fx.clips), {
      infos: [info({ duration: 1.2 }), info()],
    });
    assert.ok(errors.some((e) => e.includes('too short for the lower third')));
  });

  test('v1 manifest upgrades to light theme without music', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips, { schema_version: 1 }));
    assert.deepEqual(errors, []);
    assert.equal(manifest.theme, 'light');
    assert.equal(manifest.music, false);
    assert.equal(manifestToDict(manifest)['schema_version'], SCHEMA_VERSION);
    assert.deepEqual(manifest.timing, {
      title_seconds: 4.0,
      section_seconds: 2.2,
      lower_third_in: 0.3,
      lower_third_out: 3.5,
      lower_third_fade: 0.25,
      transition_seconds: 0.4,
      end_slate_seconds: 2.0,
    });
  });

  test('v1 timing overrides apply on top of v1 defaults', () => {
    const { manifest, errors } = fx.validate(
      goodManifest(fx.clips, { schema_version: 1, timing: { title_seconds: 6 } })
    );
    assert.deepEqual(errors, []);
    assert.equal(manifest.timing.title_seconds, 6.0);
    assert.equal(manifest.timing.end_slate_seconds, 2.0);
  });

  test('newer schema is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips, { schema_version: 3 }));
    assert.ok(errors.some((e) => e.includes('schema_version 3 is newer')));
  });

  test('boolean schema version is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips, { schema_version: true }));
    assert.ok(errors.includes('schema_version must be a positive integer'));
  });

  test('theme is case insensitive', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips, { theme: ' Dark ' }));
    assert.deepEqual(errors, []);
    assert.equal(manifest.theme, 'dark');
  });

  test('music accepts booleans and yes no strings', () => {
    assert.equal(fx.validate(goodManifest(fx.clips, { music: true })).manifest.music, true);
    assert.equal(fx.validate(goodManifest(fx.clips, { music: 'yes' })).manifest.music, true);
    assert.equal(fx.validate(goodManifest(fx.clips, { music: 'off' })).manifest.music, false);
  });

  test('title card is always on even when manifest says false', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips, { title_card: false }));
    assert.deepEqual(errors, []);
    assert.equal(manifest.titleCard, true);
  });

  test('blank created by is rejected', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['created_by'] = '   ';
    assert.ok(
      fx.validate(raw).errors.includes('clip 1: created_by is required (who made this clip?)')
    );
  });

  test('overlong fields are rejected', () => {
    const raw = goodManifest(fx.clips, { title: 'x'.repeat(121) });
    clipAt(raw, 0)['about'] = 'y'.repeat(241);
    clipAt(raw, 1)['created_by'] = 'z'.repeat(81);
    const joined = fx.validate(raw).errors.join('\n');
    assert.ok(joined.includes('title must be 120 characters or fewer'));
    assert.ok(joined.includes('about must be 240 characters or fewer'));
    assert.ok(joined.includes('created_by must be 80 characters or fewer'));
    assert.ok(!joined.includes('title-card pill'));
  });

  test('probed short clip is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips), {
      infos: [info({ duration: 0.5 }), info()],
    });
    assert.ok(errors.some((e) => e.includes('too short')));
  });

  test('probe failure is reported per clip', () => {
    const probe: Probe = () => {
      throw new RenderError('ffprobe failed for it');
    };
    const { errors } = fx.validate(goodManifest(fx.clips), { probe });
    assert.equal(errors.filter((e) => e.includes('ffprobe failed')).length, 2);
  });

  test('probe results are kept on the manifest', () => {
    const manifest = fx.manifest([info({ duration: 4.0 }), info({ duration: 7.0 })]);
    assert.deepEqual(
      manifest.clipInfos.map((i) => i.duration),
      [4.0, 7.0]
    );
  });

  test('manifest validated without a probe has no clip infos', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips));
    assert.deepEqual(errors, []);
    assert.deepEqual(manifest.clipInfos, []);
  });

  test('happy path fills v2 defaults and derives the slug', () => {
    const manifest = fx.manifest();
    assert.equal(manifest.slug, 'q3-platform-highlights');
    assert.equal(manifest.timing.title_seconds, 5.0);
    assert.equal(manifest.timing.transition_seconds, 0.6);
    assert.equal(manifest.audio.target_i, -16.0);
    assert.ok(manifest.lowerThirds && manifest.sectionCards);
  });

  test('every documented v2 default is pinned', () => {
    const manifest = fx.manifest();
    assert.deepEqual(
      { ...manifest.timing },
      {
        title_seconds: 5.0,
        section_seconds: 2.5,
        lower_third_in: 0.6,
        lower_third_out: 5.0,
        lower_third_fade: 0.3,
        transition_seconds: 0.6,
        end_slate_seconds: 5.0,
      }
    );
    assert.deepEqual(
      { ...manifest.audio },
      { target_i: -16.0, target_tp: -1.5, target_lra: 11.0, fade_seconds: 0.2 }
    );
    assert.deepEqual(
      [
        manifest.titleCard,
        manifest.sectionCards,
        manifest.lowerThirds,
        manifest.music,
        manifest.theme,
      ],
      [true, true, true, false, 'light']
    );
  });

  test('explicit v1 timing is honoured', () => {
    const manifest = fx.manifest(null, { timing: { title_seconds: 4.0, section_seconds: 2.2 } });
    assert.equal(manifest.timing.title_seconds, 4.0);
    assert.equal(manifest.timing.section_seconds, 2.2);
  });

  test('manifest round trips with theme music and trims', () => {
    const raw = goodManifest(fx.clips, { theme: 'dark', music: true });
    clipAt(raw, 0)['in'] = 1.5;
    const { manifest, errors } = fx.validate(raw);
    assert.deepEqual(errors, []);
    const data = manifestToDict(manifest);
    const clips = data['clips'] as JsonObject[];
    assert.equal(data['theme'], 'dark');
    assert.equal(data['music'], true);
    assert.equal(clips[0]?.['in'], 1.5);
    assert.ok(!('out' in (clips[0] ?? {})));
    assert.ok(!('in' in (clips[1] ?? {})));
    const again = fx.validate(parseJson(JSON.stringify(data), isRecord, 'manifest copy'));
    assert.deepEqual(again.errors, []);
    assert.deepEqual(manifestToDict(again.manifest)['clips'], data['clips']);
  });

  test('load manifest reports unreadable json', () => {
    const file = path.join(fx.root, 'manifest.json');
    writeFileSync(file, '{not json', 'utf8');
    thrown(() => loadManifest(file), ManifestError);
  });

  test('load manifest requires an object', () => {
    const file = path.join(fx.root, 'manifest.json');
    writeFileSync(file, '[]', 'utf8');
    thrown(() => loadManifest(file), ManifestError);
  });

  test('slugify collapses punctuation and whitespace', () => {
    assert.equal(slugify('  Q3: Platform — Highlights!! '), 'q3-platform-highlights');
    assert.equal(slugify('!!!'), 'highlights');
  });

  test('a derived slug stays within the 64 character limit', () => {
    const manifest = fx.manifest(null, { title: 'Quarterly platform highlights '.repeat(4) });
    assert.ok(manifest.slug.length <= 64);
    assert.match(manifest.slug, /^[a-z0-9-]+$/);
  });

  test('a slug cut at a hyphen does not end with one', () => {
    const slug = slugify(`${'a'.repeat(63)} bc`);
    assert.equal(slug, 'a'.repeat(63));
    assert.ok(!slug.endsWith('-'));
  });

  test('a manifest supplied slug cannot escape the output root', () => {
    const manifest = fx.manifest(null, { slug: '../../etc/passwd' });
    assert.ok(!manifest.slug.includes('/'));
    assert.ok(!manifest.slug.includes('..'));
  });

  test('nan and infinity timing values are rejected', () => {
    // JSON has no NaN or Infinity, so these arrive as the strings Python's float() accepts.
    let { errors } = fx.validate(goodManifest(fx.clips, { timing: { title_seconds: 'nan' } }));
    assert.ok(errors.includes('timing.title_seconds must be a positive number'));
    ({ errors } = fx.validate(goodManifest(fx.clips, { timing: { end_slate_seconds: 'inf' } })));
    assert.ok(errors.includes('timing.end_slate_seconds must be a positive number'));
    ({ errors } = fx.validate(goodManifest(fx.clips, { timing: { title_seconds: Number.NaN } })));
    assert.ok(errors.includes('timing.title_seconds must be a positive number'));
  });

  test('infinite audio targets are rejected', () => {
    let { errors } = fx.validate(goodManifest(fx.clips, { audio: { target_i: '-inf' } }));
    assert.ok(errors.includes('audio.target_i must be a finite number'));
    ({ errors } = fx.validate(goodManifest(fx.clips, { audio: { target_i: -Infinity } })));
    assert.ok(errors.includes('audio.target_i must be a finite number'));
  });

  test('an oversized lower third fade is rejected', () => {
    const raw = goodManifest(fx.clips, {
      timing: { lower_third_in: 1.0, lower_third_out: 2.0, lower_third_fade: 0.6 },
    });
    assert.ok(fx.validate(raw).errors.some((e) => e.includes('lower_third_fade must fit twice')));
  });

  test('transition longer than the shortest card is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips, { timing: { transition_seconds: 2.6 } }));
    assert.ok(errors.some((e) => e.includes('timing.transition_seconds must be < 2.5')));
  });

  test('transition is checked against trimmed clip lengths', () => {
    const raw = goodManifest(fx.clips, { timing: { transition_seconds: 1.4 } });
    Object.assign(clipAt(raw, 0), { in: 0.0, out: 1.2 });
    const { errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.ok(errors.some((e) => e.includes('timing.transition_seconds must be < 1.2')));
  });

  test('text limits count characters, not utf-16 units', () => {
    const raw = goodManifest(fx.clips, { title: '🎬'.repeat(120) });
    clipAt(raw, 0)['pill'] = '🎬'.repeat(30);
    assert.deepEqual(fx.validate(raw).errors, []);
    clipAt(raw, 0)['pill'] = '🎬'.repeat(31);
    assert.ok(fx.validate(raw).errors[0]?.startsWith('clip 1: pill is 31 characters'));
  });

  test('dates follow python strptime', () => {
    const valid = ['2026-09-10', '2026-9-1', '2024-02-29', '0001-01-01', ' 2026-09-10 '];
    const invalid = [
      '2026-02-30',
      '2025-02-29',
      '26-09-10',
      '2026-13-01',
      '2026-09-10x',
      '0000-01-01',
    ];
    for (const date of valid) {
      assert.deepEqual(fx.validate(goodManifest(fx.clips, { date })).errors, [], date);
    }
    for (const date of invalid) {
      assert.ok(
        fx.validate(goodManifest(fx.clips, { date })).errors.includes('date must be YYYY-MM-DD'),
        date
      );
    }
  });

  test('numbers in strings parse like python float', () => {
    const raw = goodManifest(fx.clips, { timing: { title_seconds: ' 4_0e-1 ' } });
    assert.equal(fx.validate(raw).manifest.timing.title_seconds, 4.0e-1 * 10);
    for (const bad of ['', '0x10', '1,5', 'five']) {
      const { errors } = fx.validate(goodManifest(fx.clips, { audio: { target_i: bad } }));
      assert.ok(errors.includes('audio.target_i must be a number'), bad);
    }
    assert.equal(
      fx.validate(goodManifest(fx.clips, { audio: { target_i: true } })).manifest.audio.target_i,
      1
    );
  });

  test('a crlf manifest file reads like an lf one', () => {
    const file = path.join(fx.root, 'manifest.json');
    const raw = goodManifest(['a.mp4', 'b.mov'], { title: 'Q3\r\nPlatform' });
    writeFileSync(file, JSON.stringify(raw, null, 2).replaceAll('\n', '\r\n'), 'utf8');
    const loaded = loadManifest(file);
    assert.deepEqual(loaded, raw);
    const pill = goodManifest(fx.clips);
    clipAt(pill, 0)['pill'] = ' Tenant\r\nonboarding\r\n';
    const clip = fx.validate(pill).manifest.clips[0];
    assert.ok(clip);
    assert.equal(pillLabel(clip), 'Tenant onboarding');
  });
});

describe('trim', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  test('negative and non numeric trims are rejected before probing', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['in'] = -1;
    clipAt(raw, 1)['out'] = 'soon';
    const { errors } = fx.validate(raw);
    assert.ok(errors.includes('clip 1: in must be a number of seconds, 0 or more'));
    assert.ok(errors.includes('clip 2: out must be a number of seconds, 0 or more'));
  });

  test('out must come after in', () => {
    const raw = goodManifest(fx.clips);
    Object.assign(clipAt(raw, 0), { in: 4, out: 4 });
    assert.ok(fx.validate(raw).errors.includes('clip 1: out must be greater than in'));
  });

  test('in past the end is rejected after probing', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['in'] = 9;
    const { errors } = fx.validate(raw, { infos: [info({ duration: 6.0 }), info()] });
    assert.ok(errors.some((e) => e.includes('in (9s) is past the end of the recording (6s)')));
  });

  test('out past the end is rejected after probing', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['out'] = 8;
    const { errors } = fx.validate(raw, { infos: [info(), info({ duration: 6.0 })] });
    assert.ok(errors.some((e) => e.includes('out (8s) is past the end')));
  });

  test('out a hair past the end is tolerated', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['out'] = 6.04;
    assert.deepEqual(fx.validate(raw, { infos: [info(), info({ duration: 6.0 })] }).errors, []);
  });

  test('a trimmed clip under a second is too short', () => {
    const raw = goodManifest(fx.clips);
    Object.assign(clipAt(raw, 0), { in: 2.0, out: 2.5 });
    const { errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.ok(errors.some((e) => e.includes('clip 1: duration 0.5s is too short')));
  });

  test('clip span', () => {
    const clip = {
      file: 'x.mp4',
      createdBy: 'A',
      about: 'B',
      trimIn: 2.0 as number | null,
      trimOut: 10.0 as number | null,
      pill: '',
    };
    assert.deepEqual(clipSpan(clip, info({ duration: 12.0 })), [2.0, 8.0]);
    clip.trimOut = null;
    assert.deepEqual(clipSpan(clip, info({ duration: 12.0 })), [2.0, 10.0]);
    clip.trimIn = null;
    clip.trimOut = 20.0;
    assert.deepEqual(clipSpan(clip, info({ duration: 12.0 })), [0.0, 12.0]);
  });
});

describe('output path', () => {
  let root: string;
  beforeEach(() => {
    root = tempDir();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('default output dir is the desktop', () => {
    assert.equal(resolveOutputDir(null), path.join(homedir(), 'Desktop'));
  });

  test('explicit output dir is used and absolute', () => {
    assert.equal(resolveOutputDir(root), root);
    assert.ok(path.isAbsolute(resolveOutputDir('rel/dir')));
    assert.equal(resolveOutputDir('~/reels'), path.join(homedir(), 'reels'));
  });

  test('existing reel is refused without force', () => {
    writeFileSync(path.join(root, 'highlights.mp4'), 'x');
    const error = thrown(() => guardExistingOutput(root, { force: false }), ManifestError);
    assert.ok(error.message.includes('--force'));
    guardExistingOutput(root, { force: true });
  });

  test('custom output name is guarded', () => {
    writeFileSync(path.join(root, 'demo.mp4'), 'x');
    guardExistingOutput(root, { force: false });
    thrown(
      () => guardExistingOutput(root, { force: false, outputName: 'demo.mp4' }),
      ManifestError
    );
  });

  test('leftover build dir does not block a retry', () => {
    mkdirSync(path.join(root, 'build'));
    guardExistingOutput(root, { force: false });
  });
});
