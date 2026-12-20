import ts from "typescript";

const hostNames = new Set(
  `window document navigator location history localStorage sessionStorage indexedDB
 fetch XMLHttpRequest WebSocket Worker Audio AudioContext webkitAudioContext Image HTMLCanvasElement
 HTMLElement OffscreenCanvas WebGLRenderingContext WebGL2RenderingContext CanvasRenderingContext2D
 requestAnimationFrame cancelAnimationFrame setTimeout setInterval performance crypto THREE UnityEngine`.split(
    /\s+/,
  ),
);

const globals = new Set([...hostNames, "Math", "Date", "globalThis", "self"]);

// No ambient libraries or package resolution. The binder still distinguishes a
// local parameter named "window" from the actual platform global.
export function parseModules(files) {
  const options = {
    allowJs: true,
    noResolve: true,
    noLib: true,
    target: ts.ScriptTarget.Latest,
    module: ts.ModuleKind.ESNext,
  };
  const host = ts.createCompilerHost(options, true);
  host.getSourceFile = (name) =>
    files.has(name)
      ? ts.createSourceFile(name, files.get(name), options.target, true)
      : undefined;
  const program = ts.createProgram([...files.keys()], options, host);
  const checker = program.getTypeChecker();
  return [...files.keys()].map((file) => {
    const source = program.getSourceFile(file);
    const imports = [],
      flags = [];
    const line = (node) =>
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    function flag(node, rule, detail) {
      flags.push({ rule, detail, line: line(node) });
    }
    function dependency(node, specifier) {
      if (specifier && ts.isStringLiteralLike(specifier))
        imports.push({ name: specifier.text, line: line(node) });
      else flag(node, "computed-import", "Use a literal module specifier");
    }
    function visit(node) {
      if (ts.isImportDeclaration(node)) dependency(node, node.moduleSpecifier);
      if (ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) dependency(node, node.moduleSpecifier);
        if (!node.exportClause || ts.isNamespaceExport(node.exportClause))
          flag(node, "wildcard-api", node.moduleSpecifier.text);
      }
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      )
        dependency(node, node.arguments[0]);
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
        dependency(node, node.argument.literal);
      if (ts.isExternalModuleReference(node)) dependency(node, node.expression);
      if (ts.isIdentifier(node) && globals.has(node.text)) {
        const p = node.parent;
        const key =
          (ts.isPropertyAccessExpression(p) && p.name === node) ||
          (p.name === node && !ts.isShorthandPropertyAssignment(p)) ||
          p.propertyName === node;
        const symbol = ts.isShorthandPropertyAssignment(p)
          ? checker.getShorthandAssignmentValueSymbol(p)
          : checker.getSymbolAtLocation(node);
        // TypeScript may infer a global from a write such as window.ui = ...
        // in another JS file. Only local bindings can shadow platform names.
        const local = symbol?.declarations?.some(
          (d) => d.getSourceFile() === source && !ts.isIdentifier(d),
        );
        if (!key && !local) {
          let name = node.text;
          let expr = node;
          const member = () => {
            const parent = expr.parent;
            if (
              ts.isPropertyAccessExpression(parent) &&
              parent.expression === expr
            )
              return parent.name.text;
            if (
              ts.isElementAccessExpression(parent) &&
              parent.expression === expr &&
              ts.isStringLiteralLike(parent.argumentExpression)
            )
              return parent.argumentExpression.text;
          };
          if (name === "globalThis" || name === "self") {
            name = member() ?? name;
            expr = p;
          }
          if (
            name === "Math" &&
            ts.isVariableDeclaration(expr.parent) &&
            ts.isObjectBindingPattern(expr.parent.name) &&
            expr.parent.name.elements.some(
              (item) => (item.propertyName ?? item.name).text === "random",
            )
          )
            flag(node, "nondeterministic", "Math.random");
          if (hostNames.has(name)) flag(node, "host-api", name);
          if (name === "Date" || (name === "Math" && member() === "random"))
            flag(
              node,
              "nondeterministic",
              name === "Date" ? "Date" : "Math.random",
            );
        }
      }
      ts.forEachChild(node, visit);
    }
    for (const d of program.getSyntacticDiagnostics(source))
      flags.push({
        rule: "syntax",
        line: source.getLineAndCharacterOfPosition(d.start).line + 1,
        detail: ts.flattenDiagnosticMessageText(d.messageText, " "),
      });
    visit(source);
    return { file, imports, flags, source, checker };
  });
}
