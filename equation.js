(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EquationEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VALID_OPS = new Set(['+', '-', '*', '/']);
  const VALID_SIGNS = new Set(['+', '-', '*', '/', '=']);

  const DISPLAY_SYMBOLS = {
    '+': '+',
    '-': '−',
    '*': '×',
    '/': '÷',
    '=': '='
  };

  function gcd(a, b) {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
      const t = x % y;
      x = y;
      y = t;
    }
    return x === 0n ? 1n : x;
  }

  function makeRat(num, den) {
    if (den === 0n) return null;
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    if (num === 0n) return { num: 0n, den: 1n };
    const g = gcd(num, den);
    return { num: num / g, den: den / g };
  }

  function ratAdd(a, b) {
    return makeRat(a.num * b.den + b.num * a.den, a.den * b.den);
  }

  function ratSub(a, b) {
    return makeRat(a.num * b.den - b.num * a.den, a.den * b.den);
  }

  function ratMul(a, b) {
    return makeRat(a.num * b.num, a.den * b.den);
  }

  function ratDiv(a, b) {
    if (b.num === 0n) return null;
    return makeRat(a.num * b.den, a.den * b.num);
  }

  function ratEq(a, b) {
    return a.num === b.num && a.den === b.den;
  }

  function formatRat(r) {
    if (!r) return '?';
    if (r.den === 1n) return r.num.toString();
    return `${r.num.toString()}/${r.den.toString()}`;
  }

  /**
   * Evaluates a single arithmetic side consisting of integer strings and binary operators (+, -, *, /).
   * Respects standard PEMDAS (* and / before + and -).
   * Uses exact BigInt rational math so 1/3*3 === 1 and large numbers never lose precision.
   * Returns { num, den } or null if invalid (e.g. divide by zero).
   */
  function evalSide(tokens) {
    if (!tokens || tokens.length === 0) return null;

    const values = [];
    const ops = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (i % 2 === 0) {
        if (tok.type !== 'num') return null;
        values.push(makeRat(BigInt(tok.text), 1n));
      } else {
        if (tok.type !== 'op') return null;
        ops.push(tok.value);
      }
    }

    if (values.length !== ops.length + 1) return null;

    // Pass 1: handle * and / left to right
    const reducedValues = [values[0]];
    const reducedOps = [];

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const rhs = values[i + 1];
      if (op === '*' || op === '/') {
        const lhs = reducedValues.pop();
        const res = op === '*' ? ratMul(lhs, rhs) : ratDiv(lhs, rhs);
        if (!res) return null;
        reducedValues.push(res);
      } else {
        reducedOps.push(op);
        reducedValues.push(rhs);
      }
    }

    // Pass 2: handle + and - left to right
    let acc = reducedValues[0];
    for (let i = 0; i < reducedOps.length; i++) {
      const op = reducedOps[i];
      const rhs = reducedValues[i + 1];
      acc = op === '+' ? ratAdd(acc, rhs) : ratSub(acc, rhs);
      if (!acc) return null;
    }

    return acc;
  }

  /**
   * Parses a slice of digits[start..end] using signs[start..end-1] into sides split on '='.
   * Rejects leading zeros on multi-digit numbers (e.g. '04'), while keeping '0' valid.
   */
  function parseSpan(digits, signs, start, end) {
    const sides = [];
    let currentTokens = [];
    let numBuf = String(digits[start]);
    let eqCount = 0;
    let opCount = 0;
    const opsUsed = [];
    const gapIndices = [];

    for (let i = start; i < end; i++) {
      const sign = signs[i];
      if (!sign) {
        numBuf += String(digits[i + 1]);
      } else {
        if (!VALID_SIGNS.has(sign)) return null;
        if (numBuf.length > 1 && numBuf[0] === '0') return null;

        currentTokens.push({ type: 'num', text: numBuf });
        numBuf = String(digits[i + 1]);
        gapIndices.push(i);

        if (sign === '=') {
          eqCount++;
          sides.push(currentTokens);
          currentTokens = [];
        } else {
          opCount++;
          opsUsed.push(sign);
          currentTokens.push({ type: 'op', value: sign });
        }
      }
    }

    if (numBuf.length > 1 && numBuf[0] === '0') return null;
    currentTokens.push({ type: 'num', text: numBuf });
    sides.push(currentTokens);

    return { sides, eqCount, opCount, opsUsed, gapIndices };
  }

  function buildDisplayText(digits, signs, start, end) {
    let out = '';
    for (let i = start; i <= end; i++) {
      out += String(digits[i]);
      if (i < end && signs[i]) {
        const s = signs[i];
        out += DISPLAY_SYMBOLS[s] || s;
      }
    }
    return out;
  }

  function isTightBoundary(signs, start, end) {
    // Must not cut off an adjacent placed sign right next to this equation.
    const leftEmpty = start === 0 || !signs[start - 1];
    const rightEmpty = end === signs.length || !signs[end];
    return leftEmpty && rightEmpty;
  }

  /**
   * Evaluates a row (digits: length N, signs: length N-1 of null|'+'|'-'|'*'|'/'|'=').
   * Returns:
   * - { status: 'valid', start, end, gapIndices, text, value, opsUsed, digitCount, hasMulDiv, sideValues }
   * - { status: 'invalid', start, end, gapIndices, text, reason, sideValues } (when a complete eq is false/div0)
   * - { status: 'needs_op', start, end, gapIndices, text } (when user wrote e.g. 5=5 with no + - * /)
   * - { status: 'none' } (no equation formed yet)
   */
  function evaluateRow(digits, signs) {
    if (!Array.isArray(digits) || !Array.isArray(signs)) {
      return { status: 'none' };
    }
    const n = digits.length;
    if (n < 2 || signs.length !== n - 1) {
      return { status: 'none' };
    }

    const validMatches = [];
    const needsOpMatches = [];
    const invalidMatches = [];

    for (let start = 0; start < n - 1; start++) {
      for (let end = start + 1; end < n; end++) {
        if (!isTightBoundary(signs, start, end)) continue;

        // Quick check: span must contain at least one '='
        let hasEq = false;
        let hasOp = false;
        for (let g = start; g < end; g++) {
          if (signs[g] === '=') hasEq = true;
          else if (signs[g] && VALID_OPS.has(signs[g])) hasOp = true;
        }
        if (!hasEq) continue;

        const parsed = parseSpan(digits, signs, start, end);
        if (!parsed) continue;

        const sideValues = [];
        let allEvaluated = true;
        let divByZero = false;

        for (let s = 0; s < parsed.sides.length; s++) {
          const val = evalSide(parsed.sides[s]);
          if (!val) {
            allEvaluated = false;
            divByZero = true;
            break;
          }
          sideValues.push(val);
        }

        const text = buildDisplayText(digits, signs, start, end);
        const digitCount = end - start + 1;

        if (!allEvaluated) {
          invalidMatches.push({
            status: 'invalid',
            start,
            end,
            gapIndices: parsed.gapIndices,
            text,
            reason: divByZero ? 'div0' : 'syntax',
            sideValues: []
          });
          continue;
        }

        const firstVal = sideValues[0];
        let allEqual = true;
        for (let s = 1; s < sideValues.length; s++) {
          if (!ratEq(firstVal, sideValues[s])) {
            allEqual = false;
            break;
          }
        }

        if (allEqual) {
          if (parsed.opCount === 0) {
            needsOpMatches.push({
              status: 'needs_op',
              start,
              end,
              gapIndices: parsed.gapIndices,
              text
            });
          } else {
            const hasMulDiv = parsed.opsUsed.some(op => op === '*' || op === '/');
            validMatches.push({
              status: 'valid',
              start,
              end,
              gapIndices: parsed.gapIndices,
              text,
              value: formatRat(firstVal),
              opsUsed: parsed.opsUsed,
              eqCount: parsed.eqCount,
              digitCount,
              hasMulDiv,
              sideValues: sideValues.map(formatRat)
            });
          }
        } else if (parsed.opCount > 0) {
          invalidMatches.push({
            status: 'invalid',
            start,
            end,
            gapIndices: parsed.gapIndices,
            text,
            reason: 'mismatch',
            sideValues: sideValues.map(formatRat)
          });
        }
      }
    }

    if (validMatches.length > 0) {
      // Prefer equations that use more signs (fullest intended expression),
      // then tightest digit span (so `7-3=4` beats a spurious wider span if both were valid).
      validMatches.sort((a, b) => {
        if (b.gapIndices.length !== a.gapIndices.length) {
          return b.gapIndices.length - a.gapIndices.length;
        }
        return a.digitCount - b.digitCount;
      });
      return validMatches[0];
    }

    if (needsOpMatches.length > 0 && invalidMatches.length === 0) {
      needsOpMatches.sort((a, b) => a.digitCount - b.digitCount);
      return needsOpMatches[0];
    }

    if (invalidMatches.length > 0) {
      // Prefer the tightest invalid span with an operator & equals
      invalidMatches.sort((a, b) => {
        const aLen = a.end - a.start;
        const bLen = b.end - b.start;
        return aLen - bLen;
      });
      return invalidMatches[0];
    }

    return { status: 'none' };
  }

  /**
   * Computes score awarded for a valid match.
   */
  function calculateScore(match, combo, rowIndexFromBottom, totalRows) {
    let base = 100;
    // Bonus for each arithmetic operator used
    for (const op of match.opsUsed) {
      base += op === '*' || op === '/' ? 60 : 30;
    }
    // Multi-digit / longer equation bonus
    if (match.digitCount > 3) {
      base += (match.digitCount - 3) * 40;
    }
    // Chained equality bonus
    if (match.eqCount > 1) {
      base += (match.eqCount - 1) * 80;
    }
    // Small urgency bonus when clearing near the top
    const heightRatio = rowIndexFromBottom / Math.max(1, totalRows);
    const dangerBonus = heightRatio >= 0.65 ? Math.round(base * 0.25) : 0;

    const multiplier = Math.min(5, Math.max(1, combo));
    return {
      points: (base + dangerBonus) * multiplier,
      base,
      dangerBonus,
      multiplier
    };
  }

  return {
    DISPLAY_SYMBOLS,
    evaluateRow,
    calculateScore,
    formatRat
  };
});
