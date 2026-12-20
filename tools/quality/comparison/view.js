const comparisonFields = [
  ["fileLines","Крупные файлы"],["functionLines","Длинные функции"],
  ["dependencies","Модули с высокой связностью"],["issues","Нарушения"],
  ["files","Файлы"],["edges","Локальные связи"],
];
function setupComparison(){
  const {head,parent,commits}=d.baselines;
  const params=new URLSearchParams(location.search);
  const base=$("compare-base"), end=$("compare-end");
  const short=sha=>sha?.slice(0,8)??"нет данных";
  const choices=[["head","Последний коммит · "+short(head)],["previous","Предыдущая проверка"],
    ["parent","Предыдущий коммит · "+short(parent)],["first","Первый замер"]];
  for(const [key,label] of choices) base.add(new Option(label,key));
  end.add(new Option("Текущий замер","current"));
  for(const select of [base,end]){
    const group=document.createElement("optgroup");
    group.label="Выбрать коммит";
    for(const [sha,row] of Object.entries(commits).reverse())
      group.append(new Option(short(sha)+" · "+date(row.time),sha));
    select.append(group);
    const key=select===base?"base":"end";
    const saved=params.get(key);
    if(saved && /^[a-f0-9]{40,64}$/.test(saved) && !commits[saved])
      select.add(new Option(short(saved)+" · нет замера",saved));
    if([...select.options].some(o=>o.value===saved)) select.value=saved;
    select.onchange=()=>{
      const url=new URL(location.href);
      url.searchParams.set(key,select.value);
      if(location.protocol!=="file:") window.history.replaceState(null,"",url);
      drawPage();
    };
  }
}

function comparisonTable(from,to,scope,compatible){
  const rows=[];
  function row(label,a,b,unit="",lower=false,compare=true){
    const valid=compare && a!=null && b!=null;
    const diff=valid ? Math.round((b-a)*100)/100 : null;
    const tone=diff ? ((diff>0)!==lower?"good":"bad") : "";
    const suffix=unit==="%"?" п. п.":"";
    const show=n=>n==null?"—":n.toLocaleString("ru-RU",{maximumFractionDigits:2});
    const value=n=>show(n)+(n==null?"":unit);
    rows.push(`<tr><td>${esc(label)}</td><td>${value(a)}</td><td>${value(b)}</td><td class="${tone}">${diff==null?"—":(diff>0?"+":"")+show(diff)+suffix}</td></tr>`);
  }
  for(const [key,label] of Object.entries(metricLabels)){
    const unit=["coverage","automation"].includes(key)?"%":"";
    row(label,from.scoring.scores[scope]?.[key],to.scoring.scores[scope]?.[key],unit,false,compatible);
  }
  for(const [key,label] of comparisonFields)
    row(label,from.structure?.[key],to.structure?.[key],"",true);
  row("Ошибки команд",from.stats.errors,to.stats.errors,"",true);
  const changes=Object.entries(to.levels??{}).filter(([key,v])=>from.levels?.[key]!=null && from.levels[key]!==v);
  for(const [key,v] of changes) row(key+" · уровень",from.levels[key],v);
  return table(["Показатель","Было","Стало","Δ"],rows.join(""));
}

function drawComparison(id){
  const {head,parent,commits,first,previous}=d.baselines;
  const key=$("compare-base").value, end=$("compare-end").value;
  const from=({head:commits[head],parent:commits[parent],first,previous})[key]??commits[key];
  const current=end==="current";
  const to=current?{...d,levels:Object.fromEntries(items.map(i=>[i.id,i.level]))}:commits[end];
  const available=from && to && !(current && d.stale);
  const compatible=available && from.scoring.version===to.scoring.version;
  const scope=d.scoring.scores[id]?id:"overview";
  const panel=$("comparison-details");
  panel.hidden=!available;
  $("compare-note").textContent=!available?
    (current && d.stale?"Ожидается актуальный замер.":"Нет подтверждённого замера для выбранной базы в этом профиле."):
    date(from.time)+" → "+date(to.time)+(compatible?"":" · Разные модели оценки. Δ баллов отключена.");
  if(available){
    $("compare-rows").innerHTML=comparisonTable(from,to,scope,compatible);
    const count=$("compare-rows").querySelectorAll("td.good,td.bad").length;
    const title=tabs[scope]??d.navigation.groups[Number(scope.slice(5))]?.name??"Обзор";
    $("compare-label").textContent=title+" · Изменилось показателей: "+count+" · Подробности";
  }
  d.comparison=compatible && current?from.scoring.scores:null;
  for(const rule of d.goals.rules) rule.before=available && current?from.levels?.[rule.id]:undefined;
  if(!current) panel.open=true;
  return !current;
}
