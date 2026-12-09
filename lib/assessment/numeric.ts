/** Small arithmetic parser for equivalent numerical forms; never evaluates code. */
export function numericalValue(input: string): number {
  const source = input.replace(/\s+/g, "").replace(/π/g, "pi");
  const tokens =
    source.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|pi|[()+\-*/^]/gi) || [];
  if (tokens.join("") !== source || tokens.length > 100)
    throw new Error(
      "Use a number or arithmetic expression, such as 1/2 or 2^3.",
    );
  let pos = 0;
  function atom(): number {
    const token = tokens[pos++];
    if (token === "(") {
      const n = sum();
      if (tokens[pos++] !== ")") throw new Error("Unbalanced parentheses");
      return n;
    }
    if (token?.toLowerCase() === "pi") return Math.PI;
    const n = Number(token);
    if (token === undefined || !Number.isFinite(n))
      throw new Error("Invalid numerical expression");
    return n;
  }
  function power(): number {
    let value = atom();
    if (tokens[pos] === "^") {
      pos++;
      value = value ** unary();
    }
    return value;
  }
  function unary(): number {
    if (tokens[pos] === "+" || tokens[pos] === "-") {
      const sign = tokens[pos++];
      return (sign === "-" ? -1 : 1) * unary();
    }
    return power();
  }
  function product(): number {
    let value = unary();
    while (["*", "/"].includes(tokens[pos])) {
      const operation = tokens[pos++],
        right = unary();
      value = operation === "*" ? value * right : value / right;
    }
    return value;
  }
  function sum(): number {
    let value = product();
    while (["+", "-"].includes(tokens[pos])) {
      const operation = tokens[pos++],
        right = product();
      value = operation === "+" ? value + right : value - right;
    }
    return value;
  }
  const result = sum();
  if (pos !== tokens.length || !Number.isFinite(result))
    throw new Error("Invalid numerical expression");
  return result;
}
