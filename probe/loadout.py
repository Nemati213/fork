"""Доверенный второй пример. Генерирует те же данные независимо от JS."""
import json


def build():
    def mul(a, b):
        return ["*", a, b]

    def portion(i):
        return ["div", mul("total", i), "count"]

    scale = ["if", "dash", "distance", 1]
    angle = mul(["-", mul(2, "i"), ["-", "count", 1]], "step")
    amount = ["-", portion(["+", "i", 1]), portion("i")]
    return dict(
        api=1,
        params=dict(distance=[2, 20, 20], count=[1, 9, 3],
                    step=[1, 20, 8], total=[9, 60, 36]),
        move=[["move", mul("dx", scale), mul("dy", scale)]],
        fire=[["repeat", "count", [["spawn", angle, amount]]]],
    )


if __name__ == "__main__":
    print(json.dumps(build(), separators=(",", ":")))
