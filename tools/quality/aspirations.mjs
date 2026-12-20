// Goals are design decisions. A passing test alone cannot raise a rule's level.
const levels = [
  ["Нет защиты", "Ошибка обнаруживается случайно. Зафиксируйте минимальный воспроизводимый пример."],
  ["Ручное правило", "Человек проверяет результат. Выделите измеримые условия и запишите ожидаемый результат."],
  ["Автоматическая проверка", "Анализатор или тест ловит ошибку. Повторите сценарий с теми же входными данными."],
  ["Проверка при выполнении", "Владелец данных отклоняет недопустимую операцию до изменения состояния. Закройте обходные пути."],
  ["Ограничение API", "Изменение проходит через единую точку входа. Проверьте, можно ли убрать противоречивые поля из модели."],
  ["Гарантия модели", "Недопустимое состояние нельзя выразить. Сохраняйте проверки внешних данных и тесты на границах."],
];

// A rule may skip a level when the owner can enforce the constraint directly.
export function aspirations(items, previous) {
  const rules = items.map(({id,level,next,target=level,action:step})=>{
    if (!levels[target] || (level < target && !(step || next))) throw Error("Missing quality goal for "+id);
    return {id, target, step:step || next, before:previous?.levels?.[id]};
  });
  return {levels,rules};
}
