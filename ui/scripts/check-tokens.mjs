// P2 Guard: Check for remaining arbitrary hex color classes in src/
// Usage: npx mjs scripts/check-tokens.mjs
// Exits with code 1 if arbitrary hex found, code 0 if clean

const fs = await import('fs');
const path = await import('path');

const srcDir = path.resolve('src');

function readFiles(dir) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (dir !== srcDir && !dir.startsWith(srcDir)) continue;
      results.push(...readFiles(path.join(dir, entry.name)));
    } else if (entry.isFile()) {
      const ext = entry.name.split('.').pop();
      if (ext === 'tsx' || ext === 'ts' || ext === 'jsx' || ext === 'js' || ext === 'css') {
        const filePath = path.join(dir, entry.name);
        const content = fs.readFileSync(filePath, 'utf-8');
        results.push({ path: filePath, content });
      }
    }
  }
  return results;
}

function hasArbitraryHex(content) {
  // Pattern: anything matching #[0-9a-fA-F]{3,8} outside of var() or token references
  // Must not be inside var(--...) or [var(...)]
  // Match hex that appears as Tailwind arbitrary class values like bg-[#abc], text-[#fff], etc.
  // We exclude patterns that are already using token vars
  const lines = content.split('\n');
  for (const line of lines) {
    // Skip lines that already use var() or token references
    if (line.includes('var(--') || line.includes('[var(')) continue;
    // Match arbitrary hex color values in Tailwind patterns
    const _arbitraryHexPattern = /#[0-9a-fA-F]{3,8}(?![^\]]*\]\s*\))/gi;
    // But exclude if inside [var(...)] or var(--...)
    // More precise: match hex that's NOT preceded by var(--) or [var(
    // Look for patterns like bg-\[#..., text-\[#..., from-\[#, to-\[#, hover:bg-\[#, etc.
    const badPatterns = [
      /bg-\[#[0-9a-fA-F]{3,8}\]/gi,
      /text-\[#[0-9a-fA-F]{3,8}\]/gi,
      /from-\[#[0-9a-fA-F]{3,8}\]/gi,
      /to-\[#[0-9a-fA-F]{3,8}\]/gi,
      /hover:bg-\[#[0-9a-fA-F]{3,8}\]/gi,
      /hover:text-\[#[0-9a-fA-F]{3,8}\]/gi,
      /hover:border-\[#[0-9a-fA-F]{3,8}\]/gi,
      /focus:[^s]\w*-\[#[0-9a-fA-F]{3,8}\]/gi,
      /shadow-\[#[0-9a-fA-F]{3,8}\]/gi,
    ];

    for (const pattern of badPatterns) {
      if (pattern.test(line)) return true;
    }

    // Also check for bare hex values that aren't token references
    // Standalone #[xxx] patterns (not part of a known token class)
    const standaloneHex = line.match(/#\[#[0-9a-fA-F]{3,8}\]/g);
    if (standaloneHex) return true;
  }
  return false;
}

const files = readFiles(srcDir);
let totalFilesChecked = 0;
let filesWithIssues = 0;
let totalIssues = 0;

console.log('Checking for arbitrary hex color classes in src/...\n');

for (const file of files) {
  totalFilesChecked++;
  if (hasArbitraryHex(file.content)) {
    filesWithIssues++;
    totalIssues++;
    // Find the specific lines with issues
    const lines = file.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (hasArbitraryHex(lines[i])) {
        // Show the line content (trimmed)
        const trimmed = lines[i].trim();
        if (trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('/*')) {
          console.log(`  ${file.path}:${i + 1}: ${trimmed.substring(0, 120)}`);
          break; // Only show first issue per file
        }
      }
    }
  }
}

console.log(`\n${totalFilesChecked} files checked, ${filesWithIssues} files with arbitrary hex issues`);

if (filesWithIssues > 0) {
  console.log(`\n❌ FAIL: ${totalIssues} arbitrary hex patterns found.`);
  process.exit(1);
} else {
  console.log('\n✅ PASS: No arbitrary hex color classes found in src/.');
  process.exit(0);
}