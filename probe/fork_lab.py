"""Сборщик программ FORK Lab на Python. Выдаёт тот же IR версии 11, что и редактор.

Запускать только свои файлы. Код выполняется при сборке, в игру попадает JSON.
"""
import json
import sys


class Cursor:
    """Прицел игрока в момент выполнения команды."""


class Hero:
    """Свой герой как цель поворота."""


class Target:
    def __init__(self, shot, radius, incoming):
        self.shot, self.radius, self.incoming = shot, radius, incoming


class Shot:
    def __init__(self, program, name):
        self._program, self._name = program, name

    def _emit(self, op, **args):
        self._program._emit(op, self._name, **args)

    def create(self, speed, energy, **options):
        # Необязательные options это angle и bounces.
        self._emit("create", speed=speed, energy=energy, **options)

    def turn_toward(self, target, rate):
        if isinstance(target, Target):
            if target.shot is not self:
                raise ValueError("Снаряд ищет цель только для себя")
            self._emit("turn", rate=rate, nearest=target.radius, incoming=target.incoming)
        elif isinstance(target, Cursor):
            self._emit("turn", rate=rate)
        elif isinstance(target, Hero):
            self._emit("turn", rate=rate, home=True)
        else:
            raise TypeError("Цель это cursor, hero, nearest(радиус) или incoming(радиус)")

    def nearest(self, radius):
        return Target(self, radius, False)

    def incoming(self, radius):
        return Target(self, radius, True)

    def slow(self, percent, time):
        self._emit("slow", percent=percent, time=time)

    def poison(self, amount):
        self._emit("poison", amount=amount)

    def drain(self, amount):
        self._emit("drain", amount=amount)

    def split(self, count, spread):
        self._emit("split", count=count, spread=spread)

    def stop(self):
        self._emit("stop")

    def charge(self, rate):
        self._emit("charge", rate=rate)

    def launch(self, speed):
        self._emit("launch", speed=speed)

    def burst(self):
        self._emit("burst")

    def shoot(self, power, interval):
        self._emit("shoot", power=power, interval=interval)

    def push(self, radius, force):
        self._emit("push", reach=radius, force=force)

    def field(self, size, mode):
        self._emit("field", size=size, mode=mode)

    # Обычный if сработал бы при сборке, поэтому условия боя задаёт with.
    def after(self, age):
        return self._program._guard(after=age)

    def near(self, radius):
        return self._program._guard(near=radius)

    # Снаряд на поле или его нет. Проверяется один раз, в начале события.
    def alive(self):
        return self._program._watch(alive=self._name)

    def gone(self):
        return self._program._watch(gone=self._name)


class _Block:
    def __init__(self, program, **change):
        self._program, self._change = program, change

    def __enter__(self):
        self._before = dict(self._program._context)
        self._program._context.update(self._change)

    def __exit__(self, *_):
        self._program._context = self._before


class Program:
    cursor = Cursor()
    hero = Hero()

    def __init__(self):
        self._ops, self._context, self._names = [], {}, 0

    def shot(self, name=None):
        self._names += 1
        return Shot(self, name or "shot%d" % self._names)

    def _guard(self, **change):
        event = self._context.get("event")
        if event not in ("tick", "hit"):
            raise ValueError("Условия доступны только в tick и hit")
        if event == "hit" and "near" in change:
            raise ValueError("В hit доступно только условие after")
        # Второе такое же условие молча заменило бы первое.
        if any(key in self._context for key in change):
            raise ValueError("Условие уже задано снаружи")
        return _Block(self, **change)

    def _watch(self, **change):
        if self._context.get("event") not in ("press", "hold", "release"):
            raise ValueError("Условия alive и gone доступны только в press, hold и release")
        if "alive" in self._context or "gone" in self._context:
            raise ValueError("Условия alive и gone нельзя вкладывать")
        return _Block(self, **change)

    def _emit(self, op, handle, **args):
        if "event" not in self._context:
            raise ValueError("Команда вне события")
        # Первая строка вне этого файла это строка автора. По ней игра покажет ошибку.
        frame = sys._getframe(1)
        while frame.f_code.co_filename == __file__:
            frame = frame.f_back
        self._ops.append(dict(op=op, handle=handle, line=frame.f_lineno, **args, **self._context))

    def _on(self, event, key):
        def register(handler):
            with _Block(self, event=event, **({} if key is None else {"key": key})):
                handler(*([Shot(self, "p")] if event in ("tick", "hit") else []))
            return handler
        return register

    def press(self, key):
        return self._on("press", key)

    def hold(self, key):
        return self._on("hold", key)

    def release(self, key):
        return self._on("release", key)

    def tick(self, key=None):
        return self._on("tick", key)

    def hit(self, key=None):
        return self._on("hit", key)

    def dash(self, direction, distance):
        self._emit("dash", "self", direction=direction, range=distance)

    def jump(self, shot):
        self._emit("jump", shot._name)

    def json(self):
        return json.dumps({"version": 11, "ops": self._ops}, separators=(",", ":"))
