// Доверенный пример автора. Результат сборки — только данные.
export function build() {
  const scale = ['if', 'dash', 'distance', 1]
  const angle = ['*', ['-', ['*', 2, 'i'], ['-', 'count', 1]], 'step']
  const amount = ['-', ['div', ['*', 'total', ['+', 'i', 1]], 'count'],
                       ['div', ['*', 'total', 'i'], 'count']]
  return {
    api: 1,
    params: { distance: [2, 20, 20], count: [1, 9, 3], step: [1, 20, 8], total: [9, 60, 36] },
    move: [['move', ['*', 'dx', scale], ['*', 'dy', scale]]],
    fire: [['repeat', 'count', [['spawn', angle, amount]]]]
  }
}
