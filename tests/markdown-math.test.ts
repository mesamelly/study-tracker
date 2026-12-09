import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizeMath } from "../lib/markdown-math";
import { Markdown } from "../components/shared";

test("model-style delimiters render inline equations, aligned derivations and matrices", () => {
  const source = String.raw`The input is \(x^{(i)}\), and $W$ has shape \(m\times n\).

\[
\begin{aligned}
z &= Wx+b \\
\frac{\partial L}{\partial W} &= g_z x^T
\end{aligned}
\]

\[A=\begin{bmatrix}1&2\\3&4\end{bmatrix}\]`;
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source }),
  );
  assert.equal((html.match(/class="katex"/g) || []).length, 5);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 2);
  assert.ok(!html.includes("katex-error"));
  assert.ok(html.includes("<math"));
  assert.ok(!html.includes("\\("));
});

test("normalization preserves code, existing dollar math, and unfinished streamed formulas", () => {
  const tick = String.fromCharCode(96);
  const source = String.raw`Use \(x^2\).

Inline code: ${tick}\(literal\)${tick}.

${tick.repeat(3)}python
value = r"\(not_math\)"
${tick.repeat(3)}

~~~text
\[also literal\]
~~~

Existing: $\text{keep \(literal\)}$.
An unfinished equation: \(x+`;
  const cleaned = normalizeMath(source);
  assert.ok(cleaned.startsWith("Use $x^2$."));
  assert.ok(cleaned.includes(tick + String.raw`\(literal\)` + tick));
  assert.ok(cleaned.includes(String.raw`value = r"\(not_math\)"`));
  assert.ok(cleaned.includes(String.raw`\[also literal\]`));
  assert.ok(cleaned.includes(String.raw`$\text{keep \(literal\)}$`));
  assert.ok(cleaned.endsWith(String.raw`\(x+`));
  assert.equal(normalizeMath(cleaned), cleaned);
});

test("concept summaries render math safely without adding paragraph elements", () => {
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      children: String.raw`Minimize \(\frac{1}{N}\sum_i L_i\). <script>alert('no')</script>`,
      inline: true,
    }),
  );
  assert.ok(html.includes('class="katex"'));
  assert.ok(!html.includes("<p>"));
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("katex-error"));
});

test("standalone double-dollar equations use display layout while inline uses stay inline", () => {
  const source = String.raw`Coefficient $$C_L$$ appears in the text.

$$\operatorname{Var}(y)=n s^2 q/2.$$

$$
g_x = W^T g_y
$$`;
  const normalized = normalizeMath(source);
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source }),
  );
  assert.equal((html.match(/class="katex"/g) || []).length, 3);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 2);
  assert.equal(normalizeMath(normalized), normalized);
  assert.ok(!html.includes("katex-error"));
});

test("pipe tables render semantic columns and equations inside their cells", () => {
  const source = String.raw`| Symbol | Role | Shape |
|---|---|---:|
| \(x^{(i)}\) | Input | \(d\times 1\) |
| $W$ | Weights | $m\times n$ |`;
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source }),
  );
  assert.ok(html.includes("<table>"));
  assert.equal((html.match(/<th(?:>| )/g) || []).length, 3);
  assert.equal((html.match(/<td(?:>| )/g) || []).length, 6);
  assert.equal((html.match(/class="katex"/g) || []).length, 4);
  assert.ok(!html.includes("katex-error"));
  assert.ok(!html.includes("|---|"));
});

test("vertical bars in table mathematics do not create extra columns", () => {
  const source = String.raw`| Meaning | Expression |
|---|---|
| Absolute value | \(\left|x\right|\) |
| Norm | $\|x\|_2$ |
| Probability | \(P(A|B)\) |`;
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source }),
  );
  assert.equal((html.match(/<td(?:>| )/g) || []).length, 6);
  assert.equal((html.match(/class="katex"/g) || []).length, 3);
  assert.ok(html.includes("∥"));
  assert.ok(!html.includes("katex-error"));
});

test("unfinished lesson drafts do not activate source links or fetch figures before validation", () => {
  const source =
    "A draft with $x^2$, [a citation](/?view=sources&source=unknown&page=1), and ![An original figure](/api/figure/unknown?course=unknown).";
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source, draft: true }),
  );
  assert.ok(html.includes('class="katex"'));
  assert.ok(html.includes("a citation"));
  assert.ok(html.includes("An original figure"));
  assert.ok(!html.includes("<a "));
  assert.ok(!html.includes("<img"));
});

test("numbered practice preserves indented display math and all following questions", () => {
  const source = String.raw`1. **Calculate.** Change the output parameters to
   $$
   W_2=\begin{bmatrix}2&1\end{bmatrix},
   \qquad b_2=-\frac12.
   $$
   Derive the score on each side of $x_1=x_2$.

2. **Derive.** Explain the mask $D$ and the $2^m$ bound.

3. **Explain.** Cross an activation boundary without changing class.

4. **Justify.** Can the score equal $x_1x_2$ on $[-1,1]^2$?`;
  assert.equal(normalizeMath(source), source);
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source }),
  );
  assert.ok(!html.includes("katex-error"));
  assert.equal((html.match(/<ol>/g) || []).length, 1);
  assert.equal((html.match(/<li>/g) || []).length, 4);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 1);
  const firstItem = html.split("<li>")[1].split("</li>")[0];
  assert.ok(firstItem.includes('class="katex-display"'));
  assert.ok(firstItem.includes("Derive the score on each side"));
});

test("single-line and bracket-delimited display equations stay inside nested lists", () => {
  const source = String.raw`1. Compute the update.
   $$w_{new}=w-\eta g$$
   Then evaluate $w_{new}$.

   1. Compute the hidden state.
      \[
      h=\begin{bmatrix}1\\0\end{bmatrix}
      \]
      Continue with $h$.

2. Check the norm.
   \[\|h\|_2=1\]
   Explain the result.`;
  const normalized = normalizeMath(source);
  assert.equal(normalizeMath(normalized), normalized);
  const html = renderToStaticMarkup(
    createElement(Markdown, { children: source }),
  );
  assert.ok(!html.includes("katex-error"));
  assert.equal((html.match(/<ol>/g) || []).length, 2);
  assert.equal((html.match(/<li>/g) || []).length, 3);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 3);
  assert.ok(html.includes("Explain the result."));
});
