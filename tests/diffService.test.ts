import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/services/diffService.js';

describe('parseUnifiedDiff', () => {
  it('parses file paths, line numbers, additions, deletions, and classifications', () => {
    const diff = [
      'diff --git a/src/auth/jwtValidator.ts b/src/auth/jwtValidator.ts',
      'index 1111111..2222222 100644',
      '--- a/src/auth/jwtValidator.ts',
      '+++ b/src/auth/jwtValidator.ts',
      '@@ -10,2 +10,3 @@ export function verifyToken(token: string) {',
      '   const issuer = "https://auth.example.com";',
      '-  return decode(token);',
      '+  return verify(token, issuer);',
      '+  // enforced signature check',
      'diff --git a/tests/auth/jwtValidator.test.ts b/tests/auth/jwtValidator.test.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/tests/auth/jwtValidator.test.ts',
      '@@ -0,0 +1,2 @@',
      '+import { verifyToken } from "../../src/auth/jwtValidator";',
      '+expect(verifyToken("bad")).toThrow();'
    ].join('\n');

    const parsed = parseUnifiedDiff(diff);
    expect(parsed.files).toHaveLength(2);
    expect(parsed.totalAdditions).toBe(4);
    expect(parsed.totalDeletions).toBe(1);

    const authFile = parsed.files[0];
    expect(authFile?.path).toBe('src/auth/jwtValidator.ts');
    expect(authFile?.isAuthOrSecuritySensitive).toBe(true);
    expect(authFile?.isTestFile).toBe(false);
    expect(authFile?.addedLines).toEqual([
      { lineNumber: 11, content: '  return verify(token, issuer);' },
      { lineNumber: 12, content: '  // enforced signature check' }
    ]);

    const testFile = parsed.files[1];
    expect(testFile?.isTestFile).toBe(true);
    expect(testFile?.additions).toBe(2);
  });
});
