# FORK Класс

Практика по программированию для школ, кружков и курсов. Учитель создаёт группу и раздаёт код. Ученик входит по коду и имени, без почты, пишет несколько строк на JavaScript из FORK Lab и сразу видит бой. Сервер сам проверяет решение на нескольких сценах. Учитель видит, кто решил, кто застрял и на какой ошибке.

**Почему это можно проверять на сервере.** Код ученика разбирается в ограниченный список команд и не исполняется. Симуляция повторяется шаг в шаг, поэтому одна программа всегда получает один результат.

## Устройство

| Часть | Файлы |
|---|---|
| Проверка решения | `src/challenge.ts`, задачи в `src/challenges.ts` |
| Эталонные решения для учителя | `server/solutions.ts`, в клиент не попадают |
| Сервер | `server/*.ts`, Node.js 26, `node:http`, `node:sqlite`, без новых зависимостей |
| Страницы | `class.html` (о продукте), `play.html` (ученик), `teacher.html` (кабинет), код в `src/class/` |

Сервер запускается командой `npm run serve`. Адреса: `/` — о продукте, `/play` — ученик, `/teacher` — кабинет, `/arena` — игра FORK. Файлы берутся из `dist`. Настройки через окружение: `PORT` (8787), `HOST` (127.0.0.1), `FORK_DB` (`data/fork.sqlite`), `FORK_ORIGIN` (публичный адрес, при https включает Secure у cookie), `FORK_PROXY=1` (доверять X-Forwarded-For).

## Данные

- **Организация** — школа или частный преподаватель. Тариф `trial`, `solo` или `school` и дата окончания.
- **Учитель** — почта, имя, пароль (scrypt). Роль `owner` или `teacher`.
- **Группа** — название, код входа из 6 знаков без похожих символов, открыт ли вход, список выданных задач по порядку.
- **Ученик** — имя внутри группы и личный ключ из 6 знаков для входа с другого устройства. Почту, телефон и фамилию не спрашиваем.
- **Попытка** — исходный код, итог проверки, звёзды, энергия, число команд, первая ошибка, версия движка, время.

## Тарифы

| | trial | solo | school |
|---|---|---|---|
| Срок | 14 дней | по оплате | по оплате |
| Учителей | 1 | 1 | 20 |
| Групп | 1 | 5 | 200 |
| Учеников в группе | 15 | 40 | 40 |
| Своих задач | 3 | 50 | 500 |

После окончания срока данные доступны для чтения и выгрузки, новые группы, входы новых учеников и проверки отклоняются с кодом `plan_expired`. Оплата по счёту: учитель оставляет заявку, владелец сервиса включает тариф командой `npm run admin -- plan <orgId> <plan> <дней>`.

## API

Запросы и ответы в JSON. Ошибка — `{"error":{"code":"...","message":"текст для человека"}}` с кодом 4xx. Сессии в cookie `fork_t` (учитель) и `fork_s` (ученик), HttpOnly, SameSite=Strict. Изменяющие запросы принимаются только с собственного Origin. Время — миллисекунды UTC.

Общие типы:

```ts
type Me={user:{id:number,name:string,email:string,role:'owner'|'teacher'},
  org:{id:number,name:string,plan:'trial'|'solo'|'school',until:number,active:boolean,
    limits:{teachers:number,groups:number,students:number,tasks:number}}}
type GroupInfo={id:number,name:string,code:string,open:boolean,archived:boolean,created:number,
  students:number,tasks:string[],solved:number,lastActive:number|null}
// клетка таблицы: лучший результат решённой задачи или последняя попытка нерешённой
type Cell={tries:number,ok:boolean,stars:number,energy:number,ops:number,passed:number,total:number,
  last:number,error:string}
type Task={id:string,title:string,topic:string,level:1|2|3}
```

Учитель:

| Запрос | Тело | Ответ |
|---|---|---|
| `POST /api/signup` | `{org,name,email,password}` | `Me` |
| `POST /api/login` | `{email,password}` | `Me` |
| `POST /api/logout` | | `{ok:true}` |
| `GET /api/me` | | `Me` |
| `GET /api/groups` | | `{groups:GroupInfo[]}` |
| `POST /api/groups` | `{name,tasks?:string[]}` | `GroupInfo`, без `tasks` выдаются все задачи |
| `PATCH /api/groups/:id` | `{name?,open?,archived?,tasks?,newCode?:true}` | `GroupInfo` |
| `DELETE /api/groups/:id` | | `{ok:true}`, удаляет учеников и попытки |
| `GET /api/groups/:id` | | `{group:GroupInfo,tasks:Task[],students:{id,nick,created,lastSeen,cells:Record<string,Cell>}[]}` |
| `GET /api/groups/:id/report.csv` | | CSV с BOM и `;` для Excel |
| `GET /api/students/:id/tries?task=ID` | | `{tries:{id,task,source,ok,stars,energy,ops,passed,total,error,created}[]}`, новые сверху, до 50 |
| `POST /api/students/:id/key` | | `{key}` новый личный ключ |
| `DELETE /api/students/:id` | | `{ok:true}` |
| `GET /api/solutions/:task` | | `{source,note}` эталон, только учителю |
| `POST /api/teachers` | `{name,email,password}` | `{id,name,email,role}`, только owner |
| `GET /api/teachers` | | `{teachers:[…]}` |
| `DELETE /api/teachers/:id` | | `{ok:true}`, только owner, не себя |
| `POST /api/password` | `{old,new}` | `{ok:true}`, выходит на других устройствах |
| `GET /api/tasks` | | `{tasks:(Challenge & {solution:string})[]}`, свои задачи школы |
| `POST /api/tasks` | `{task:Challenge,solution}` | `{task,report}`. Эталон обязан решать задачу, а заготовка нет |
| `PATCH /api/tasks/:id` | `{task,solution}` | `{task,report}` |
| `DELETE /api/tasks/:id` | | `{ok:true}`, задача исчезает из групп |
| `POST /api/billing` | `{plan:'solo'|'school',company,inn?,contact,comment?}` | `{id,status:'new'}` |

Ученик:

| Запрос | Тело | Ответ |
|---|---|---|
| `POST /api/join` | `{code,nick,key?}` | `{student:{id,nick,key},group:{name}}`. Если имя занято и ключ не подошёл — `409 nick_taken` |
| `GET /api/play` | | `{student:{id,nick,key},group:{name},tasks:Task[],cells:Record<string,Cell>,sources:Record<string,string>,custom:Challenge[]}`, в `sources` последний отправленный код, в `custom` выданные задачи школы |
| `POST /api/submit` | `{task,source}` | `{report:Report,cell:Cell}`, `Report` из `src/challenge.ts` |
| `GET /api/board` | | `{rows:{nick,stars,solved,energy,me:boolean}[]}` |
| `POST /api/leave` | | `{ok:true}` |

Лучший результат: сначала решено, затем больше звёзд, меньше энергии, меньше команд. В таблице группы сортировка по звёздам, числу решённых, затем меньшей сумме энергии решённых задач. Неудачные попытки место не ухудшают.

## Свои задачи

Учитель расставляет героя и мишени, пишет эталон и записывает собственную игру. Запись превращается в ключевые кадры сценария. Формат проверяет `src/custom.ts`: сервер собирает задачу заново из известных полей, ограничивает размеры и принимает её, только если эталон проходит все сцены, а заготовка нет. Номера вида `own-12` видны только своей школе.

## Команды владельца сервиса

`npm run admin -- <команда>`

| Команда | Что делает |
|---|---|
| `orgs`, `invoices` | Список школ и заявок |
| `plan <orgId> <тариф> <дней>` | Включает тариф |
| `invoice <id> <new\|sent\|paid\|cancelled>` | Меняет статус заявки |
| `password <почта>` | Выдаёт временный пароль и завершает сессии учителя |
| `demo <почта>` | Создаёт вымышленную школу «Пример» с 12 учениками для показа |
| `export-org <orgId> <файл>` | Выгружает данные школы без паролей и ключей |
| `delete-org <orgId> <точное название>` | Удаляет школу навсегда |
| `backup <файл>` | Копия всей базы |
