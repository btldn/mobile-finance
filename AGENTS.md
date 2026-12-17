# Правила проекта

## Перед правкой файлов

Перед созданием или изменением файлов покажи план в чате и дождись явного подтверждения пользователя. В плане перечисли файлы или группы файлов, шаги, допущения с альтернативами и границы правки. Подтверждение опубликованного плана разрешает выполнить входящие в него шаги.

## Интерфейс

- Используй shadcn/ui и общие токены темы. Сначала проверь `components/README.md` и существующие компоненты.
- Собирай новые экраны из имеющихся элементов. Для общих различий используй варианты и композицию. Добавляй общий компонент, когда он решает отдельную задачу или повторяется.
- При добавлении или изменении общего компонента обнови запись в `components/README.md`. Укажи назначение, варианты и короткий пример использования.
- Проверяй основные действия на мобильной ширине и с клавиатуры. Нижнее меню должно учитывать безопасную область iPhone.

## Данные

- Храни денежные суммы в целых копейках. Проверяй входные данные на сервере. Предусматривай конфликт одновременных изменений.
- Офлайн-копия предназначена для просмотра. Выход из аккаунта очищает её. Секреты сервера и реальные суммы из Excel хранятся вне репозитория.
- Применяй миграции при разработке к отдельной тестовой базе. Изменения рабочей базы выполняются по отдельному указанию пользователя.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
