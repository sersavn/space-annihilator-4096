// Emit one tab-separated AST fact per line. Input is parsed, never compiled.
#![forbid(unsafe_code)]
use syn::{
    spanned::Spanned,
    visit::{self, Visit},
    UseTree,
};

struct Scan;
fn path(prefix: &str, tree: &UseTree) {
    let line = tree.span().start().line;
    match tree {
        UseTree::Path(p) => path(&format!("{prefix}{}::", p.ident), &p.tree),
        UseTree::Group(g) => {
            for child in &g.items {
                path(prefix, child)
            }
        }
        UseTree::Name(n) => println!("use\t{line}\t{prefix}{}", n.ident),
        UseTree::Rename(n) => println!("use\t{line}\t{prefix}{}", n.ident),
        UseTree::Glob(_) => println!("use\t{line}\t{prefix}*"),
    }
}
fn function(sig: &syn::Signature, body: &syn::Block) {
    let start = sig.span().start().line;
    println!("function\t{start}\t{}", body.span().end().line - start + 1);
}

impl<'ast> Visit<'ast> for Scan {
    fn visit_item_use(&mut self, item: &'ast syn::ItemUse) {
        path("", &item.tree)
    }
    fn visit_item_fn(&mut self, item: &'ast syn::ItemFn) {
        function(&item.sig, &item.block);
        if item.attrs.iter().any(|a| a.path().is_ident("test")) {
            println!("test\t{}\t{}", item.span().start().line, item.sig.ident);
            println!("end\t{}\t{}", item.span().end().line, item.sig.ident);
        }
        visit::visit_item_fn(self, item)
    }
    fn visit_impl_item_fn(&mut self, item: &'ast syn::ImplItemFn) {
        function(&item.sig, &item.block);
        visit::visit_impl_item_fn(self, item)
    }
    fn visit_item_struct(&mut self, item: &'ast syn::ItemStruct) {
        if matches!(
            item.ident.to_string().as_str(),
            "World"
                | "World3d"
                | "Blueprint"
                | "Flight"
                | "Crew"
                | "Interior"
                | "Sortie"
                | "Inertia"
                | "Body"
        ) {
            println!("owner\t{}\t{}", item.span().start().line, item.ident);
            for f in &item.fields {
                if !matches!(f.vis, syn::Visibility::Inherited) {
                    println!("exposed\t{}\t{}", f.span().start().line, item.ident);
                }
            }
        }
        visit::visit_item_struct(self, item)
    }
    fn visit_path(&mut self, p: &'ast syn::Path) {
        if p.segments.len() > 1 {
            let parts: Vec<_> = p.segments.iter().map(|s| s.ident.to_string()).collect();
            println!("path\t{}\t{}", p.span().start().line, parts.join("::"));
        }
        visit::visit_path(self, p)
    }
    fn visit_macro(&mut self, m: &'ast syn::Macro) {
        if let Some(name) = m.path.segments.last() {
            if matches!(
                name.ident.to_string().as_str(),
                "include_str" | "include_bytes" | "include_wgsl" | "include"
            ) {
                if let Ok(s) = m.parse_body::<syn::LitStr>() {
                    println!(
                        "asset\t{}\t{}",
                        m.span().start().line,
                        s.value().escape_default()
                    );
                }
            }
        }
        visit::visit_macro(self, m)
    }
}
fn main() {
    for file in std::env::args().skip(1) {
        println!("file\t0\t{file}");
        let source = std::fs::read_to_string(file).expect("Read Rust input");
        match syn::parse_file(&source) {
            Ok(ast) => Scan.visit_file(&ast),
            Err(e) => println!("syntax\t{}\t{}", e.span().start().line, e),
        }
    }
}
