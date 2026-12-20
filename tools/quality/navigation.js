function drawNavigation(id){
  const links=entries=>Object.entries(entries).map(([key,label])=>
    `<a href="#${key}" ${id===key?'aria-current="page"':""}>${label}</a>`).join("");
  $("nav").innerHTML=links(d.navigation.management);
  $("mechanisms").innerHTML=d.navigation.groups.map((group,n)=>
    `<div role="group" aria-label="${group.name}"><strong>${links({["group"+n]:group.name})}</strong>${links(group.tabs)}</div>`).join("");
}
function maturityView(){
  const {met,levels}=d.navigation;
  const targets=d.goals.levels.map((_,n)=>d.goals.rules.filter(r=>r.target===n).length);
  return `<section class="maturity">
    <div><a href="#rules">Зрелость правил ↗</a>
    <div class="score">${met} <small>из ${items.length}</small></div>
    <span>достигли целевого уровня</span></div>
    <div class="distribution">${levels.map((n,k)=>`<a href="#aspirations" data-focus-level="${k}" title="${esc(d.goals.levels[k][1])}">
      <small>Уровень ${k}</small><strong>${n} <small>→ ${targets[k]}</small></strong>
      <span>${esc(d.goals.levels[k][0])}</span></a>`).reverse().join("")}</div>
    <small>Число правил на каждом уровне · сейчас → по плану. Уровни задаются при ревью и не зависят от последнего прогона.</small>
    </section>`;
}
function mechanismContext(id){
  const notes={
    contracts:"Ограничения API и проверка входных данных.",
    static:'Проверки исходного кода. <a href="#architecture">Границы слоёв ↗</a>',
    expert:d.portable?"Укажите автора, независимого проверяющего и доказательства в feedback.json.":"Сохраните решение и доказательства по версии исходников в reviews.json."
  };
  return notes[id]?`<p>${notes[id]}</p>`:"";
}
