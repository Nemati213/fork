"""Примеры FORK Lab на Python. Должны совпадать с одноимёнными на JavaScript."""
import json
import sys

from fork_lab import Program


def guided_rocket():
    game = Program()
    rocket = game.shot("rocket")

    @game.press("LMB")
    def launch():
        rocket.create(speed=220, energy=40)

    @game.hold("LMB")
    def steer():
        rocket.turn_toward(game.cursor, 180)

    @game.release("LMB")
    def split():
        rocket.split(8, 360)

    return game


def mine():
    game = Program()
    bomb = game.shot("mine")

    @game.press("LMB")
    def launch():
        bomb.create(speed=300, energy=45)

    @game.tick()
    def wait(p):
        with p.after(850):
            p.stop()
            with p.near(105):
                p.burst()

    return game


def interceptor():
    game = Program()
    guard = game.shot("guard")

    @game.press("LMB")
    def launch():
        guard.create(speed=180, energy=48)
        guard.field(45, "absorb")

    @game.tick()
    def chase(p):
        p.turn_toward(p.incoming(320), 540)

    return game


def drone():
    game = Program()
    helper = game.shot("drone")

    @game.press("LMB")
    def launch():
        helper.create(speed=250, energy=75)

    @game.tick()
    def guard(p):
        with p.after(500):
            p.stop()
            p.turn_toward(p.nearest(280), 300)
            p.shoot(8, 700)

    return game


def boomerang():
    game = Program()
    blade = game.shot("blade")

    @game.press("LMB")
    def throw():
        blade.create(speed=300, energy=32)

    @game.tick()
    def back(p):
        with p.after(600):
            p.turn_toward(game.hero, 200)

    return game


def pincers():
    game = Program()

    @game.press("LMB")
    def launch():
        for name, angle in (("left", -70), ("right", 70)):
            game.shot(name).create(speed=300, energy=18, angle=angle)

    @game.tick()
    def close(p):
        with p.after(200):
            p.turn_toward(game.cursor, 200)

    return game


def ricochet():
    game = Program()

    @game.press("LMB")
    def launch():
        game.shot("ball").create(speed=620, energy=32, bounces=4)

    return game


def well():
    game = Program()

    @game.press("LMB")
    def launch():
        game.shot("well").create(speed=360, energy=60)

    @game.tick()
    def pull(p):
        with p.after(500):
            p.stop()
            p.push(170, -170)
        with p.after(2200):
            p.burst()

    return game


def dash_and_mine():
    game = Program()
    bomb, shot = game.shot("mine"), game.shot("shot")

    @game.press("Space")
    def leave():
        bomb.create(speed=80, energy=35)
        bomb.stop()
        game.dash("move", 160)

    @game.tick("Space")
    def wait(p):
        with p.near(105):
            p.burst()

    @game.press("LMB")
    def fire():
        shot.create(speed=540, energy=22)

    return game


def teleport():
    game = Program()
    pearl = game.shot("pearl")

    @game.press("Space")
    def throw():
        pearl.create(speed=420, energy=8, bounces=2)

    @game.release("Space")
    def land():
        game.jump(pearl)

    @game.press("LMB")
    def fire():
        game.shot("shot").create(speed=620, energy=28)

    return game


def freeze():
    game = Program()

    @game.press("LMB")
    def launch():
        game.shot("ice").create(speed=620, energy=30)

    @game.hit("LMB")
    def chill(p):
        p.slow(50, 1500)

    @game.press("Space")
    def throw():
        game.shot("spear").create(speed=420, energy=45)

    return game


def thorn():
    game = Program()

    @game.press("LMB")
    def launch():
        game.shot("thorn").create(speed=420, energy=34)

    @game.tick()
    def steer(p):
        p.turn_toward(p.nearest(110), 300)

    @game.hit()
    def poison(p):
        p.poison(24)

    return game


def leech():
    game = Program()

    @game.press("LMB")
    def launch():
        game.shot("leech").create(speed=540, energy=30)

    @game.hit()
    def steal(p):
        p.drain(18)

    return game


def charged_shot():
    game = Program()
    ball = game.shot("ball")

    @game.press("LMB")
    def prepare():
        ball.create(speed=80, energy=20)
        ball.stop()

    @game.hold("LMB")
    def charge():
        ball.charge(60)

    @game.release("LMB")
    def fire():
        ball.launch(800)

    return game


def recharge_shield():
    game = Program()
    shield = game.shot("shield")

    @game.press("Space")
    def protect():
        shield.create(speed=80, energy=45)
        shield.stop()
        shield.field(90, "reflect")

    @game.hold("Space")
    def charge():
        shield.charge(40)

    @game.press("LMB")
    def fire():
        game.shot("bolt").create(speed=720, energy=24)

    return game


def button_mine():
    game = Program()
    bomb, shot = game.shot("mine"), game.shot("shot")

    @game.press("Space")
    def switch():
        with bomb.alive():
            bomb.burst()
        with bomb.gone():
            bomb.create(speed=80, energy=40)
            bomb.stop()

    @game.press("LMB")
    def fire():
        shot.create(speed=620, energy=22)

    return game


def machine_gun():
    game = Program()
    shot = game.shot("shot")

    @game.press("LMB")
    def first():
        shot.create(speed=800, energy=12)

    @game.hold("LMB")
    def following():
        with shot.gone():
            shot.create(speed=800, energy=12)

    return game


def snare():
    game = Program()
    mine, shot = game.shot("mine"), game.shot("shot")

    @game.press("Space")
    def place():
        with mine.alive():
            mine.burst()
        with mine.gone():
            mine.create(speed=80, energy=45)
            mine.stop()

    @game.hold("E")
    def pull():
        mine.push(200, -170)

    @game.press("LMB")
    def fire():
        shot.create(speed=620, energy=20)

    return game


EXAMPLES = {
    "Капкан": snare,
    "Мина по кнопке": button_mine,
    "Автомат": machine_gun,
    "Заряженный выстрел": charged_shot,
    "Подпитка щита": recharge_shield,
    "Заморозка": freeze,
    "Телепорт": teleport,
    "Ядовитый шип": thorn,
    "Кража энергии": leech,
    "Управляемая ракета": guided_rocket,
    "Мина": mine,
    "Перехватчик": interceptor,
    "Дрон-стрелок": drone,
    "Бумеранг": boomerang,
    "Рикошет": ricochet,
    "Воронка": well,
    "Клещи": pincers,
    "Рывок и мина": dash_and_mine,
}

if __name__ == "__main__":
    out = {name: json.loads(build().json()) for name, build in EXAMPLES.items()}
    sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False).encode())
