(()=>{
  const root=document.getElementById("roborev");
  if(location.hostname!=="127.0.0.1") return;
  const $=id=>root.querySelector("#roborev-"+id);
  const labels={commit:"Последний коммит",recent:"Последние 5 коммитов",codebase:"Вся кодовая база",ship:"Корпус",helm:"Пилотирование",crew:"Экипаж"};
  const stages={open:"Новое",confirmed:"Подтверждено",rejected:"Отклонено",fixed:"Исправлено",tested:"Добавлен тест",prevented:"Предотвращено"};
  const date=at=>new Date(at).toLocaleString("ru-RU");
  const label=r=>r.sha.slice(0,8)+" · "+date(r.at)+" · "+labels[r.scope];
  const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
  let previous="",pending=false;
  function showSettings(options){
    $("file").href=options.link;
    $("current").textContent=options.error||options.model+" · "+options.reasoning+" · лимит агентов "+options.parallelAgents;
    $("options").textContent=options.error?"":"Тайм-аут на часть · "+options.timeoutSeconds+" с";
    $("config").textContent=options.error||(
      "roborev review --local --agent codex --model "+options.model+" --reasoning "+options.reasoning+
      "\n\n# config.toml\n"+options.config);
  }
  function render(data){
    showSettings(data.settings);
    const {mode,history,active,queued}=data;
    $("switch").disabled=false;
    $("local").hidden=true;
    $("switch").setAttribute("aria-pressed",mode!=="off");
    $("switch").textContent=mode==="off"?"Включить":"Выключить";
    $("mode").value=mode==="auto"?"auto":"manual";
    $("mode").disabled=mode==="off";
    $("run").disabled=!!active || mode==="off" || !!data.settings.error;
    $("state").textContent=active?"Проверка · "+label(active)+" · "+active.options.model+(active.total?" · "+active.done+"/"+active.total:""):mode==="off"?"Выключено":queued?"В очереди · "+queued:"Готов к проверке";
    if(previous===JSON.stringify(history)) return;
    previous=JSON.stringify(history);
    const opened=new Set([...$("history").querySelectorAll("details[open]")].map(el=>el.dataset.at));
    $("history").replaceChildren();
    const findings=history.flatMap(r=>r.findings??[]);
    const confirmed=findings.filter(f=>["confirmed","fixed","tested","prevented"].includes(f.status)).length;
    const rejected=findings.filter(f=>f.status==="rejected").length;
    const prevented=findings.filter(f=>f.status==="prevented").length;
    const tokens=history.reduce((n,r)=>n+(r.tokens||0),0);
    if(history.length) $("history").append(element("p", "Замечаний · "+findings.length+"   /   Подтверждено · "+confirmed+
      "   /   Отклонено · "+rejected+"   /   Предотвращено · "+prevented+
      "   /   Токенов на подтверждение · "+(confirmed?Math.round(tokens/confirmed):"—")));
    $("count").textContent=history.length;
    for(const r of history){
      const entry=document.createElement("details");
      entry.dataset.at=r.at;
      entry.open=opened.has(r.at);
      entry.append(element("summary",label(r)+" · "+(r.error?"Ошибка":"Замечаний · "+r.findings.length)));
      if(r.options) entry.append(element("small",r.options.model+" · "+r.options.reasoning+
        " · лимит агентов "+r.options.parallelAgents+" · частей "+(r.parts??"—")));
      entry.append(element("p",r.error||r.summary));
      for(const [index,f] of (r.findings??[]).entries()){
        const stage=document.createElement("select");
        stage.setAttribute("aria-label","Статус замечания "+(index+1));
        for(const [key,name] of Object.entries(stages))stage.add(new Option(name,key));
        stage.value=f.status??"open";
        stage.onchange=()=>sync("mark:"+Date.parse(r.at)+":"+index+":"+stage.value);
        entry.append(element("b",[f.severity,f.file,f.line].filter(Boolean).join(" · ")),
          element("p",f.problem),element("p",f.fix),stage);
      }
      if(r.paths) entry.append(element("small",r.tokens+" токенов · "+r.paths.join(", ")));
      $("history").append(entry);
    }
  }
  async function sync(action){
    if(pending)return;
    pending=true;
    try{
      const res=await fetch("/roborev",action?{method:"POST",headers:{"X-RoboRev-Action":action}}:{});
      if(!res.ok) throw Error();
      render(await res.json());
    }catch{$("state").textContent="RoboRev недоступен. Проверьте quality:watch.";}
    finally{pending=false;}
  }
  $("switch").onclick=()=>sync($("switch").getAttribute("aria-pressed")==="true"?"off":"manual");
  $("mode").onchange=()=>sync($("mode").value);
  $("run").onclick=()=>{
    const scope=$("scope").value;
    if(scope==="commit" || confirm(labels[scope]+" · исходники из Git будут отправлены в Codex по частям. Это может потребовать десятков запросов. Продолжить?")) sync(scope);
  };
  sync();
  setInterval(()=>sync(),4000);
})();
