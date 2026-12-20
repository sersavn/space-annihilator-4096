(()=>{
  const version=document.currentScript.dataset.version;
  const bar=document.createElement("div");
  bar.style.cssText="position:sticky;top:0;z-index:20;background:#102d39;color:#86f4df;padding:10px 3%;font:14px system-ui;white-space:pre-wrap";
  document.body.prepend(bar);
  async function update(){
    try {
      const state=await (await fetch("/status",{cache:"no-store"})).json();
      if(version!==state.version) return location.reload();
      bar.textContent=["● LIVE",state.message,"Изменено файлов · "+state.changed,
        "Связанных тестовых файлов · "+(state.tests??"…"),"В очереди · "+state.pending].join("    ");
      if(state.problem) bar.textContent+="\n"+state.problem;
      bar.style.color=state.problem?"#ffba91":"#86f4df";
    } catch {
      bar.textContent="Нет связи с quality:watch · показан последний снимок";
    }
    setTimeout(update,1000);
  }
  update();
})();
