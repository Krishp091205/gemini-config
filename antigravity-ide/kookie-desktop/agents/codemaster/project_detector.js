/* ============================================================================
   CODEMASTER — PROJECT DETECTOR
   Detects what type of code project lives in a directory.
   ============================================================================ */

'use strict';

const fs   = require('fs');
const path = require('path');

// ── Signature files per project type ─────────────────────────────────────────
const SIGNATURES = [
  { type: 'Python',     files: ['requirements.txt', 'setup.py', 'pyproject.toml', 'Pipfile', '.python-version'] },
  { type: 'React',      files: ['package.json'], keywords: { 'package.json': 'react' } },
  { type: 'Node.js',    files: ['package.json', 'yarn.lock', 'pnpm-lock.yaml'] },
  { type: 'TypeScript', files: ['tsconfig.json'] },
  { type: '.NET / C#',  files: ['*.csproj', '*.sln', 'global.json'] },
  { type: 'Java',       files: ['pom.xml', 'build.gradle', 'build.gradle.kts', 'gradlew'] },
  { type: 'Rust',       files: ['Cargo.toml'] },
  { type: 'Go',         files: ['go.mod', 'go.sum'] },
  { type: 'Flutter',    files: ['pubspec.yaml'] },
  { type: 'C / C++',    files: ['CMakeLists.txt', 'Makefile', '*.vcxproj'] },
  { type: 'PHP',        files: ['composer.json', 'composer.lock'] },
  { type: 'Ruby',       files: ['Gemfile', 'Gemfile.lock', '.ruby-version'] },
  { type: 'HTML/CSS',   files: ['index.html'] },
];

async function detect(dir = process.cwd()) {
  if (!fs.existsSync(dir)) return { type: null, dir };

  let entries = [];
  try { entries = fs.readdirSync(dir); } catch (_) { return { type: null, dir }; }

  for (const sig of SIGNATURES) {
    for (const sigFile of sig.files) {
      const isGlob = sigFile.startsWith('*');
      const found  = isGlob
        ? entries.some(e => e.endsWith(sigFile.slice(1)))
        : entries.includes(sigFile);

      if (found) {
        // Extra keyword check
        if (sig.keywords) {
          const [kwFile, kwValue] = Object.entries(sig.keywords)[0];
          try {
            const content = fs.readFileSync(path.join(dir, kwFile), 'utf8');
            if (!content.toLowerCase().includes(kwValue)) continue;
          } catch (_) { continue; }
        }
        return { type: sig.type, dir, detectedFile: sigFile };
      }
    }
  }

  return { type: null, dir };
}

module.exports = { detect };
