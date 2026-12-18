/**
 * Lightweight, string-aware TypeScript type annotation stripper for browser sandbox execution.
 * Removes TS interfaces, type aliases, generic type params, param/return annotations,
 * variable type annotations, and `as Type` assertions while keeping runtime JS intact.
 */
export function stripTypeScriptTypes(source: string): string {
  // Replace string literals and comments with placeholders so colons/brackets inside strings stay untouched
  const literals: string[] = [];
  const placeholder = (index: number) => `__CM_LIT_${index}__`;

  let masked = source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    (match) => {
      const idx = literals.length;
      literals.push(match);
      return placeholder(idx);
    }
  );

  const restore = (text: string) =>
    text.replace(/__CM_LIT_(\d+)__/g, (_, i) => literals[Number(i)] ?? '');

  // Helper to skip balanced delimiter groups: (), [], {}, <>
  const skipBalanced = (text: string, start: number, openCh: string, closeCh: string): number => {
    let depth = 0;
    let i = start;
    while (i < text.length) {
      if (text[i] === openCh) depth += 1;
      else if (text[i] === closeCh) {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
      i += 1;
    }
    return text.length;
  };

  // Strip top-level `interface Foo ... { ... }` and `type Foo = ...;`
  const stripTypeDeclarations = (input: string): string => {
    let out = '';
    let i = 0;
    while (i < input.length) {
      const slice = input.slice(i);
      const ifaceMatch = slice.match(/^(?:export\s+)?interface\s+[A-Za-z_$][\w$]*(?:\s*<[^>]*>)?(?:\s+extends\s+[^{]+)?\s*\{/);
      if (ifaceMatch && (i === 0 || /[\n;{}]/.test(input[i - 1]) || /\s/.test(input[i - 1]))) {
        const braceStart = i + ifaceMatch[0].length - 1;
        i = skipBalanced(input, braceStart, '{', '}');
        continue;
      }

      const typeMatch = slice.match(/^(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:\s*<[^>]*>)?\s*=/);
      if (typeMatch && (i === 0 || /[\n;{}]/.test(input[i - 1]) || /\s/.test(input[i - 1]))) {
        let j = i + typeMatch[0].length;
        let braceDepth = 0;
        let parenDepth = 0;
        let angleDepth = 0;
        while (j < input.length) {
          const ch = input[j];
          if (ch === '{') braceDepth += 1;
          else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
          else if (ch === '(') parenDepth += 1;
          else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
          else if (ch === '<') angleDepth += 1;
          else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
          else if ((ch === ';' || ch === '\n') && braceDepth === 0 && parenDepth === 0 && angleDepth === 0) {
            j += 1;
            break;
          }
          j += 1;
        }
        i = j;
        continue;
      }

      out += input[i];
      i += 1;
    }
    return out;
  };

  masked = stripTypeDeclarations(masked);

  // Strip generic <...> right after `function name` and before `(`
  masked = masked.replace(/\bfunction(\s+[A-Za-z_$][\w$]*)?\s*<[^>{}()=;]+>\s*\(/g, (_m, name) =>
    `function${name ?? ''} (`
  );

  // Strip variable declaration type annotations: `const x: Type = ...` or `let x: Type;`
  const stripVarAndParamAndReturnTypes = (input: string): string => {
    // Pass 1: Variable annotations (`const|let|var ident: Type =` or `;`)
    let res = '';
    let i = 0;
    const varDeclRe = /\b(const|let|var)\s+([A-Za-z_$][\w$]*)\s*:/g;
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    while ((match = varDeclRe.exec(input)) !== null) {
      res += input.slice(lastIdx, match.index + match[1].length + 1 + (match[0].indexOf(match[2]) - match[1].length - 1) + match[2].length);
      let j = varDeclRe.lastIndex;
      let angle = 0;
      let brace = 0;
      let paren = 0;
      let bracket = 0;
      while (j < input.length) {
        const ch = input[j];
        if (ch === '<') angle += 1;
        else if (ch === '>') angle = Math.max(0, angle - 1);
        else if (ch === '{') brace += 1;
        else if (ch === '}') brace = Math.max(0, brace - 1);
        else if (ch === '(') paren += 1;
        else if (ch === ')') paren = Math.max(0, paren - 1);
        else if (ch === '[') bracket += 1;
        else if (ch === ']') bracket = Math.max(0, bracket - 1);
        else if ((ch === '=' && input[j + 1] !== '>') || ch === ';' || ch === '\n') {
          if (angle === 0 && brace === 0 && paren === 0 && bracket === 0) break;
        }
        j += 1;
      }
      res += ' ';
      lastIdx = j;
      varDeclRe.lastIndex = j;
    }
    res += input.slice(lastIdx);

    // Pass 2: Function parameter list `: Type` & closing `) : ReturnType { | =>`
    const out: string[] = [];
    i = 0;
    while (i < res.length) {
      if (res[i] === ')') {
        out.push(')');
        i += 1;
        // Look ahead for `: ReturnType` before `{` or `=>`
        let ws = i;
        while (ws < res.length && /\s/.test(res[ws])) ws += 1;
        if (res[ws] === ':') {
          let j = ws + 1;
          let angle = 0;
          let brace = 0;
          let paren = 0;
          let bracket = 0;
          let foundBodyStart = false;
          while (j < res.length) {
            const ch = res[j];
            if (ch === '<') angle += 1;
            else if (ch === '>' && res[j - 1] !== '=') angle = Math.max(0, angle - 1);
            else if (ch === '{') {
              if (angle === 0 && brace === 0 && paren === 0 && bracket === 0) {
                foundBodyStart = true;
                break;
              }
              brace += 1;
            } else if (ch === '}') {
              brace = Math.max(0, brace - 1);
            } else if (ch === '(') {
              paren += 1;
            } else if (ch === ')') {
              paren = Math.max(0, paren - 1);
            } else if (ch === '[') {
              bracket += 1;
            } else if (ch === ']') {
              bracket = Math.max(0, bracket - 1);
            } else if (ch === '=' && res[j + 1] === '>') {
              if (angle === 0 && brace === 0 && paren === 0 && bracket === 0) {
                foundBodyStart = true;
                break;
              }
            } else if (ch === ';' || ch === ',') {
              if (angle === 0 && brace === 0 && paren === 0 && bracket === 0) break;
            }
            j += 1;
          }
          if (foundBodyStart) {
            out.push(' ');
            i = j;
            continue;
          }
        }
        continue;
      }

      // Check if we are entering a parameter list after `function ... (` or `=>` arrow param `(`
      const tail = out.join('');
      const looksLikeParamOpen =
        res[i] === '(' &&
        (/\bfunction\s*(?:[A-Za-z_$][\w$]*)?\s*$/.test(tail) ||
          /=\s*$/.test(tail) ||
          /(?:^|[\n;{,])\s*(?:const|let|var)?\s*[A-Za-z_$][\w$]*\s*$/.test(tail) === false);

      if (res[i] === '(' && isFunctionParamParen(res, i)) {
        // Parse inside parameter list until matching ')' then let next iteration handle ')' + return type
        const endParen = skipBalanced(res, i, '(', ')');
        const inner = res.slice(i + 1, endParen - 1);
        out.push('(', stripParamAnnotations(inner));
        i = endParen - 1;
        continue;
      }

      if (!looksLikeParamOpen && false) {
        // unreachable
      }

      out.push(res[i]);
      i += 1;
    }

    return out.join('');
  };

  const isFunctionParamParen = (text: string, openIdx: number): boolean => {
    // Check forward for matching `)` followed by `:` + `{`/`=>`, or `{`, or `=>`
    const closeIdx = skipBalanced(text, openIdx, '(', ')');
    const afterClose = text.slice(closeIdx).trimStart();
    if (afterClose.startsWith('=>')) return true;
    const beforeOpen = text.slice(Math.max(0, openIdx - 80), openIdx).trimEnd();
    if (/\bfunction(?:\s+[A-Za-z_$][\w$]*)?$/.test(beforeOpen)) return true;
    if (afterClose.startsWith(':') || afterClose.startsWith('{')) {
      // Ensure beforeOpen looks like a method/function header or arrow params, not `if (...) {` or `while (...) {` or `{ key: (...)`
      if (/\b(if|for|while|switch|catch|with)\s*$/.test(beforeOpen)) return false;
      return afterClose.startsWith('{')
        ? /(?:function(?:\s+[A-Za-z_$][\w$]*)?|[A-Za-z_$][\w$]*)\s*$/.test(beforeOpen)
        : true;
    }
    return false;
  };

  const stripParamAnnotations = (params: string): string => {
    let out = '';
    let i = 0;
    let brace = 0;
    let bracket = 0;
    let paren = 0;
    while (i < params.length) {
      const ch = params[i];
      if (ch === '{') brace += 1;
      else if (ch === '}') brace = Math.max(0, brace - 1);
      else if (ch === '[') bracket += 1;
      else if (ch === ']') bracket = Math.max(0, bracket - 1);
      else if (ch === '(') paren += 1;
      else if (ch === ')') paren = Math.max(0, paren - 1);

      if (ch === ':' && brace === 0 && bracket === 0 && paren === 0) {
        // Optional parameter `x?: Type` -> remove trailing `?` right before `:`
        if (out.trimEnd().endsWith('?')) {
          out = out.replace(/\?\s*$/, '');
        }
        // Skip type expression until `,`, `=` (not `=>`), or end
        let j = i + 1;
        let tAngle = 0;
        let tBrace = 0;
        let tBracket = 0;
        let tParen = 0;
        while (j < params.length) {
          const tc = params[j];
          if (tc === '<') tAngle += 1;
          else if (tc === '>' && params[j - 1] !== '=') tAngle = Math.max(0, tAngle - 1);
          else if (tc === '{') tBrace += 1;
          else if (tc === '}') tBrace = Math.max(0, tBrace - 1);
          else if (tc === '[') tBracket += 1;
          else if (tc === ']') tBracket = Math.max(0, tBracket - 1);
          else if (tc === '(') tParen += 1;
          else if (tc === ')') tParen = Math.max(0, tParen - 1);
          else if (
            tAngle === 0 &&
            tBrace === 0 &&
            tBracket === 0 &&
            tParen === 0 &&
            (tc === ',' || (tc === '=' && params[j + 1] !== '>'))
          ) {
            break;
          }
          j += 1;
        }
        i = j;
        continue;
      }

      if (ch === '?' && brace === 0 && bracket === 0 && paren === 0) {
        const nextNonWs = params.slice(i + 1).trimStart()[0];
        if (nextNonWs === ',' || nextNonWs === '=' || nextNonWs === undefined) {
          i += 1;
          continue;
        }
      }

      out += ch;
      i += 1;
    }
    return out;
  };

  masked = stripVarAndParamAndReturnTypes(masked);

  // Strip `as Type` expressions (e.g. `as const`, `as string[]`, `as Record<string, number>`)
  masked = masked.replace(
    /\s+\bas\s+(?:const|[A-Za-z_$][\w$.]*(?:\s*<[^>]+>)?(?:\[\])*|\{[^}]+\})/g,
    ''
  );

  // Also strip simple call-site generic type arguments like `new Map<string, number>()` or `new Set<number>()`
  masked = masked.replace(
    /\b(new\s+[A-Za-z_$][\w$.]*)\s*<[^<>()\n;]+>\s*\(/g,
    '$1('
  );

  // Strip TypeScript postfix non-null assertions (e.g. `map.get(k)!`, `val!`, `arr[0]!`) while preserving `!=` / `!==` and prefix `!x`
  masked = masked.replace(/([A-Za-z0-9_$)\]])!(?!=)/g, '$1');

  return restore(masked);
}

/**
 * Validates that a SQL sandbox query is strictly read-only (SELECT or WITH CTE)
 * and blocks destructive statements or multi-statement escapes.
 */
export function validateSqlReadOnly(queryText: string): string {
  const withoutComments = queryText
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*--.*$/gm, '')
    .trim();

  if (!withoutComments) {
    throw new Error('Enter a SELECT or WITH query before running.');
  }

  if (!/^(select|with)\b/i.test(withoutComments)) {
    throw new Error('Only read-only SELECT or WITH queries are permitted in the SQL sandbox.');
  }

  // Strip single-quoted string literals before checking for forbidden DDL/DML keywords
  const withoutStrings = withoutComments.replace(/'(?:''|[^'])*'/g, "''");
  const strippedTrailingSemi = withoutStrings.replace(/;\s*$/, '');
  if (strippedTrailingSemi.includes(';')) {
    throw new Error('Multiple SQL statements are not allowed in the sandbox.');
  }

  if (/\b(insert|update|delete|drop|alter|create|attach|detach|pragma|replace|vacuum)\b/i.test(strippedTrailingSemi)) {
    throw new Error('Write or schema-modifying SQL keywords are not allowed in the sandbox.');
  }

  return withoutComments;
}
