// ast_reader.mjs — read what a page's code actually wires, by parsing it (acorn + acorn-walk, the same parser the
// user's harvest_functions.cjs and research/decompose.mjs use). Nothing is run.
// It follows an element from where code gets hold of it (getElementById, querySelector(All), $('#id'), closest)
// through variables, to what is done with it:
//   handles-<event>  : addEventListener(event) on it, el.on<event> = ..., onclick="" in the page, or a
//                      document/container listener whose handler checks for it (event delegation)
//   filled-by-code   : innerHTML / textContent / innerText / value set, appendChild / append / replaceChildren /
//                      insertAdjacentHTML / prepend called on it, or a canvas getContext on it
//   read-by-code     : any reference at all
// Classes count too: querySelectorAll('.x').forEach(el => el.addEventListener('click', ...)) wires every element
// with class x.
import * as acorn from "acorn";
import * as walk from "acorn-walk";

const FILL = new Set(["innerHTML", "textContent", "innerText", "value", "src", "outerHTML"]);
const FILL_CALL = new Set(["appendChild", "append", "replaceChildren", "insertAdjacentHTML", "prepend", "getContext", "insertBefore", "replaceWith"]);

function selectorTargets(s) {           // '#a', '.b', '#a .c' -> {ids, classes} (last simple selector counts)
  const last = String(s).trim().split(/[\s>+~]+/).pop() ?? "";
  return { ids: [...last.matchAll(/#([\w-]+)/g)].map(m => m[1]), classes: [...last.matchAll(/\.([\w-]+)/g)].map(m => m[1]) };
}
const str = n => n && (n.type === "Literal" && typeof n.value === "string" ? n.value : n.type === "TemplateLiteral" && n.expressions.length === 0 ? n.quasis[0].value.cooked : null);

/** What a node refers to, as element targets: {ids, classes} or null */
const WRAP = new Map(), STRS = new Map();   // per parse: helper functions that wrap a lookup; loop variables that hold known strings
const strsOf = (n) => { const s = str(n); if (s) return [s]; if (n?.type === "Identifier" && STRS.has(n.name)) return STRS.get(n.name); return null; };
function targetOf(n, vars) {
  if (!n) return null;
  if (n.type === "Identifier") return vars.get(n.name) ?? null;
  if (n.type === "CallExpression") {
    const c = n.callee, name = c.type === "MemberExpression" ? (c.property.name ?? c.property.value) : c.name, vals = strsOf(n.arguments[0]), a0 = vals?.[0];
    if (c.type === "Identifier" && WRAP.has(name) && vals) { const how = WRAP.get(name); return vals.reduce((t, v) => { const x = how === "id" ? { ids: [v], classes: [] } : selectorTargets(v); return { ids: [...t.ids, ...x.ids], classes: [...t.classes, ...x.classes] }; }, { ids: [], classes: [] }); }
    if (name === "getElementById" && vals) return { ids: vals, classes: [] };
    if (name === "getElementById" && a0) return { ids: [a0], classes: [] };
    if (["querySelector", "querySelectorAll", "closest", "$", "jQuery"].includes(name) && a0) return selectorTargets(a0);
    if (name === "getElementsByClassName" && a0) return { ids: [], classes: a0.split(/\s+/) };
  }
  if (n.type === "MemberExpression" && n.computed) return targetOf(n.object, vars);   // list[0]
  return null;
}

export function readWiring(js) {
  const out = { ids: new Map(), classes: new Map() }, add = (t, link) => { if (!t) return;
    for (const id of t.ids) { if (!out.ids.has(id)) out.ids.set(id, new Set()); out.ids.get(id).add(link); }
    for (const c of t.classes) { if (!out.classes.has(c)) out.classes.set(c, new Set()); out.classes.get(c).add(link); } };
  let ast; try { ast = acorn.parse(js, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true }); }
  catch { try { ast = acorn.parse(js, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true }); } catch (e) { return { ...out, error: e.message }; } }
  const vars = new Map(); WRAP.clear(); STRS.clear();
  // the same name can be used in different places for different elements: keep everything it was ever bound to
  const bind = vars.set.bind(vars); vars.set = (k, t) => { const o = vars.get(k); return bind(k, o ? { ids: [...new Set([...o.ids, ...t.ids])], classes: [...new Set([...o.classes, ...t.classes])] } : t); };
  // pass 0: helpers like  $ = id => document.getElementById(id)  or  function q(s) { return document.querySelector(s) }
  walk.full(ast, n => {
    const fn = n.type === "VariableDeclarator" && n.init && /Function/.test(n.init.type) ? [n.id.name, n.init] : n.type === "FunctionDeclaration" && n.id ? [n.id.name, n] : null;
    if (!fn || !fn[1].params?.[0] || fn[1].params[0].type !== "Identifier") return;
    const p0 = fn[1].params[0].name; walk.full(fn[1].body, k => { if (k.type !== "CallExpression" || k.arguments[0]?.type !== "Identifier" || k.arguments[0].name !== p0) return;
      const m = k.callee.type === "MemberExpression" ? k.callee.property.name : null;
      if (m === "getElementById") WRAP.set(fn[0], "id"); else if (m === "querySelector" || m === "querySelectorAll") WRAP.set(fn[0], "sel"); });
  });
  // loop variables over a list of strings:  for (const id of ['a','b'])  /  ['a','b'].forEach(id => ...)
  walk.full(ast, n => {
    if (n.type === "ForOfStatement" && n.right.type === "ArrayExpression" && n.left.type === "VariableDeclaration" && n.left.declarations[0].id.type === "Identifier") {
      const v = n.right.elements.map(str).filter(Boolean); if (v.length) STRS.set(n.left.declarations[0].id.name, v); }
    if (n.type === "CallExpression" && n.callee.type === "MemberExpression" && n.callee.property.name === "forEach" && n.callee.object.type === "ArrayExpression" && n.arguments[0]?.params?.[0]?.type === "Identifier") {
      const v = n.callee.object.elements.map(str).filter(Boolean); if (v.length) STRS.set(n.arguments[0].params[0].name, v); }
  });
  // pass 1: variables that hold elements (const x = getElementById('x'); forEach(el => ...) params)
  walk.full(ast, n => {
    if (n.type === "VariableDeclarator" && n.id.type === "Identifier") { const t = targetOf(n.init, vars); if (t) vars.set(n.id.name, t); }
    if (n.type === "AssignmentExpression" && n.left.type === "Identifier") { const t = targetOf(n.right, vars); if (t) vars.set(n.left.name, t); }
    if (n.type === "CallExpression" && n.callee.type === "MemberExpression" && ["forEach", "map"].includes(n.callee.property.name)) {
      const t = targetOf(n.callee.object, vars), f = n.arguments[0];
      if (t && f && f.params?.[0]?.type === "Identifier") vars.set(f.params[0].name, t);
    }
    if (n.type === "ForOfStatement" && n.left.type === "VariableDeclaration") { const t = targetOf(n.right, vars), id = n.left.declarations[0].id; if (t && id.type === "Identifier") vars.set(id.name, t); }
  });
  // pass 2: what is done with them
  walk.full(ast, n => {
    // handed to other code (new SceneView(canvas), render(el), mount(el)): that code owns it from here
    if ((n.type === "NewExpression" || n.type === "CallExpression") && !(n.callee.type === "MemberExpression" && ["getElementById", "querySelector", "querySelectorAll", "addEventListener", "closest", "getElementsByClassName"].includes(n.callee.property.name)))
      for (const a of n.arguments) { const t = targetOf(a, vars); if (t) { add(t, "read-by-code"); add(t, "filled-by-code"); } }
    const t0 = targetOf(n, vars); if (t0 && n.type === "CallExpression") add(t0, "read-by-code");
    if (n.type === "Identifier" && vars.has(n.name)) add(vars.get(n.name), "read-by-code");
    if (n.type === "CallExpression" && n.callee.type === "MemberExpression") {
      const m = n.callee.property.name, obj = targetOf(n.callee.object, vars);
      if (m === "addEventListener") {
        const ev = str(n.arguments[0]);
        if (obj && ev) add(obj, "handles-" + ev);
        // delegation: a listener on something else whose handler mentions '#id' / 'id' / '.class'
        if (!obj && ev && n.arguments[1]) walk.full(n.arguments[1], k => { const s = str(k); if (!s) return;
          const t = s.startsWith("#") || s.startsWith(".") ? selectorTargets(s) : /^[\w-]+$/.test(s) ? { ids: [s], classes: [s] } : null; if (t) add(t, "handles-" + ev); });
      }
      if (obj && FILL_CALL.has(m)) add(obj, "filled-by-code");
    }
    if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression") {
      const p = n.left.property.name, obj = targetOf(n.left.object, vars);
      if (obj && FILL.has(p)) add(obj, "filled-by-code");
      if (obj && /^on\w+$/.test(p ?? "")) add(obj, "handles-" + p.slice(2));
    }
  });
  return out;
}
