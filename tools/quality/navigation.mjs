const management = {
  aspirations:"Aspirations", overview:"Обзор", changes:"Изменения",
  history:"История", gaps:"Слепые зоны", rules:"Зрелость правил", product:"Геймплей"
};

const groups = [
  {name:"Предотвращение", tabs:{architecture:"Архитектура",state:"Состояние",contracts:"Контракты"}},
  {name:"Статический контроль", tabs:{static:"Статический анализ",dependencies:"Зависимости"}},
  {name:"Динамические проверки", tabs:{testing:"Тесты",determinism:"Детерминизм",performance:"Регрессии производительности"}},
  {name:"Ручной контроль", tabs:{manual:"Ревью",expert:"Экспертная оценка"}}
];

export function navigation(items, goals, {product=true}={}) {
  const menu={...management};
  if(!product)delete menu.product;
  const tabs = Object.assign({},menu,...groups.map(g=>g.tabs));
  const views = Object.fromEntries(Object.keys(tabs).map(id=>[id,[]]));
  const targets = new Map(goals.rules.map(r=>[r.id,r]));
  const levels = goals.levels.map(()=>0);
  let met=0;
  for (const item of items) {
    const goal=targets.get(item.id);
    if (!goal || !views[item.area]) throw Error("Missing dashboard route or goal for "+item.id);
    levels[item.level]++;
    if (item.level>=goal.target) met++;
    views[item.area].push(item.id);
    views.rules.push(item.id);
    if (item.area!=="contracts" && item.level>=4) views.contracts.push(item.id);
    if (item.area!=="static" && item.suite==="architecture") views.static.push(item.id);
    if (item.metric && item.area!=="static") views.static.push(item.id);
    if (item.metric==="dependencies" || item.suite==="architecture") views.dependencies.push(item.id);
    if (item.manual && item.area!=="manual") {
      views.expert.push(item.id);
    }
  }
  return {management:menu,groups,tabs,views,met,levels};
}
