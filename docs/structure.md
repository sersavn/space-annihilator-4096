# Карта проекта

[Архитектура и границы зависимостей](../ARCHITECTURE.md) · [Дорожная карта](../ROADMAP.md) · [Проверки](../QUALITY.md)

## Движок

| Каталог | Сейчас | Для следующих этапов |
| --- | --- | --- |
| [engine/core](../engine/core/) | `time` считает тики, `diagnostics` собирает телеметрию | `entity`, `jobs`, `memory`, `events` |
| [engine/simulation](../engine/simulation/) | `coordinates` задаёт типы координат, `physics` отвечает за инерцию, `movement` за шаг движения и позу | `collision`, `spatial` |
| [engine/presentation](../engine/presentation/) | `rendering` содержит wgpu, шейдер и Three.js, `lighting` задаёт свет в ангаре, `camera` отвечает за ракурс | `animation`, `audio`, `vfx` |
| [engine/platform](../engine/platform/) | `native` запускает окно, `browser` связывает интерфейс и Wasm, `input` обрабатывает мышь и клавиши | `networking` |

## Игра и проверка

- [game/ships](../game/ships/) содержит каталог, модели движения и шаг флота. [game/crew](../game/crew/) управляет передачей штурвала. Выбор сценария находится в [game/scene.rs](../game/scene.rs). Профили встроены из [game/config](../game/config/), чтобы симуляцию можно было переносить отдельно.
- В `game/combat`, `game/weapons`, `game/projectiles`, `game/damage` и `game/ai` будут игровые правила соответствующих систем. Файлы `.gitkeep` сохраняют пустые каталоги в Git. При добавлении первого модуля их можно удалить.
- [assets](../assets/) хранит чертежи. [web](../web/) содержит страницы, стили и сборку для браузера.
- [scenarios](../scenarios/) содержит воспроизведение полёта Finch, [reference](../reference/) хранит эталонные данные и проверки.
- В [tests](../tests/) находятся проверки каталога и геометрии. Модульные тесты Rust остаются рядом с кодом.
- [benchmarks](../benchmarks/) содержит контрольный замер движения. Пример [fleet3d](../game/examples/fleet3d.rs) остаётся в пакете игры, чтобы его можно было запускать без приложения.
- [tools](../tools/) и [quality-kit](../quality-kit/) содержат инструменты анализа и выпуска.

## Добавление модуля

Выберите владельца состояния. Объявите модуль в соответствующем `lib.rs` с относительным путём через `#[path]`. Для текущего анализатора имя файла должно совпадать с именем модуля и быть уникальным внутри пакета. Зарегистрируйте слой и допустимые зависимости в [quality.json](../quality.json). Проверьте изменения командами `npm run check:architecture` и `npm run quality`.

Графика и платформенные адаптеры лежат внутри каталога engine, но собираются отдельно от space-core. Условия переноса перечислены в [инструкции](../ARCHITECTURE.md#как-перенести).
