import { describe, expect, it } from 'vitest';
import { areasFromWords, roomsFromWords, type OcrWord } from './roomLabels';

const w = (text: string, x0: number, y0: number, width = text.length * 12, height = 24): OcrWord =>
  ({ text, x0, y0, x1: x0 + width, y1: y0 + height });
const IMAGE = { width: 1000, height: 1400 };

describe('rooms from the words printed on a plan', () => {
  it('reads the sample plan exactly as OCR returned it, sizes split over words included', () => {
    // What Tesseract gave for output/demo-assets/demo-floor-plan.png.
    const words = [
      w('LOUNGE', 238, 269), w('KITCHEN', 675, 269),
      w('5.0', 244, 300), w('x', 278, 304, 8), w('4.5m', 294, 300),
      w('3.6', 684, 300), w('x4.5m', 718, 300),
      w('BEDROOM', 215, 719), w('1', 357, 719, 10), w('BEDROOM', 655, 719), w('2', 795, 719, 10),
      w('4.2x4.0m', 244, 750), w('3.6', 684, 750), w('x4.0m', 718, 750),
      w('BEDROOM', 215, 1129), w('3', 355, 1129, 10), w('BATHROOM', 657, 1129),
      w('4.2x3.8m', 244, 1160), w('2.4', 684, 1160), w('x3.8m', 718, 1160),
    ];
    const rooms = roomsFromWords(words, IMAGE);
    expect(rooms.map((r) => `${r.name} ${r.width}x${r.length}`)).toEqual([
      'Lounge 5x4.5', 'Kitchen 3.6x4.5', 'Bedroom 1 4.2x4', 'Bedroom 2 3.6x4', 'Bedroom 3 4.2x3.8', 'Bathroom 2.4x3.8',
    ]);
  });

  it('puts back a decimal point the text reader dropped, and drops sizes no room has', () => {
    // "3.5m x 3.0m" read as "35m x 30m" once made a 9 m² kitchen 1,050 m².
    const rooms = roomsFromWords([
      w('KITCHEN', 100, 100), w('35m', 100, 130), w('x', 150, 130, 8), w('30m', 162, 130),
      w('GARAGE', 500, 100), w('250', 500, 130), w('x', 550, 130, 8), w('30', 562, 130),
    ], IMAGE);
    expect(rooms).toEqual([expect.objectContaining({ name: 'Kitchen', width: 3.5, length: 3 })]);
  });

  it('reads a room number stuck to its name, and a size printed a line below among wall specks', () => {
    const rooms = roomsFromWords([
      w('BEDROOM2', 100, 100), w('3.5mx3.0m', 100, 130),
      // Specks from walls and hatching, each a sliver of a line on its own.
      w('|', 400, 300, 4, 6), w('/', 420, 320, 4, 6), w('_', 440, 340, 4, 6), w('7', 460, 360, 4, 6),
      w('BATHROOM', 500, 500), w('2.5m', 500, 542), w('x', 550, 542, 8), w('1.8m', 562, 542),
    ], IMAGE);
    expect(rooms.map((r) => `${r.name} ${r.width}x${r.length}`)).toEqual(['Bedroom 2 3.5x3', 'Bathroom 2.5x1.8']);
  });

  it('keeps a genuine large room as printed', () => {
    const rooms = roomsFromWords([w('LOUNGE', 100, 100), w('12.0', 100, 130), w('x', 150, 130, 8), w('6.5', 162, 130)], IMAGE);
    expect(rooms).toMatchObject([{ name: 'Lounge', width: 12, length: 6.5 }]);
  });

  it('reads millimetres and the × sign', () => {
    const rooms = roomsFromWords([w('GARAGE', 100, 100), w('6000', 100, 130), w('×', 160, 130, 8), w('3500', 172, 130)], IMAGE);
    expect(rooms).toMatchObject([{ name: 'Garage', width: 6, length: 3.5 }]);
  });

  it('keeps two-word names together', () => {
    const rooms = roomsFromWords([w('MASTER', 100, 100), w('BEDROOM', 180, 100), w('4.5', 120, 130), w('x', 160, 130, 8), w('4.0', 172, 130)], IMAGE);
    expect(rooms[0].name).toBe('Master Bedroom');
  });

  it('pairs a size printed beside the name on the same line', () => {
    const rooms = roomsFromWords([w('KITCHEN', 100, 100), w('3.6x4.5', 200, 100)], IMAGE);
    expect(rooms).toMatchObject([{ name: 'Kitchen', width: 3.6, length: 4.5 }]);
  });

  it('ignores numbers that are not room sizes, and names far from any size', () => {
    const rooms = roomsFromWords([
      w('SCALE', 50, 1350), w('1:100', 120, 1350),
      w('LOUNGE', 100, 100),
      w('VERANDAH', 600, 100), w('2.4x1200', 600, 900), // far below, and 1,200 m is not a room
    ], IMAGE);
    expect(rooms).toEqual([]);
  });

  it('gives nothing for a plan with no printed sizes', () => {
    expect(roomsFromWords([w('LOUNGE', 100, 100), w('KITCHEN', 400, 100)], IMAGE)).toEqual([]);
  });
});

describe('mixed imperial and metric plan labels', () => {
  it.each(["11'4 x 8'8", "11’4 x 8’8", "11′4 x 8′8", '11"4 x 8"8', "125 x 10'4"])(
    'does not price inches as metres in %s', imperial => {
      const labels = [w('KITCHEN', 100, 100), w(imperial, 100, 130)];
      expect(roomsFromWords(labels, IMAGE)).toEqual([]);
      expect(roomsFromWords([...labels, w('3.5m x 2.6m', 100, 160)], IMAGE))
        .toEqual([expect.objectContaining({ name: 'Kitchen', width: 3.5, length: 2.6 })]);
    },
  );
});

describe('labels from estate-agent plans', () => {
  // Word boxes as Tesseract returned them for the brochure benchmark in
  // docs/MEASURED_PLAN_CHECKS.md, trimmed to the room in question.
  it('reads a size whose sides are split by "into bay"', () => {
    const rooms = roomsFromWords([
      w('MASTER', 1052, 1702, 205, 38), w('BEDROOM', 1274, 1702, 256, 38),
      w("15'6", 1071, 1757, 88, 38), w('into', 1177, 1758, 79, 37), w('bay.', 1273, 1758, 90, 47),
      w('x', 1383, 1767, 24, 27), w("11'8", 1427, 1757, 89, 38),
      w('4.7m', 1048, 1812, 110, 37), w('into', 1177, 1813, 79, 37), w('bay.', 1274, 1813, 90, 47),
      w('x', 1382, 1823, 25, 26), w('3.6m', 1424, 1812, 109, 38),
    ], { width: 1790, height: 2870 });
    expect(rooms).toMatchObject([{ name: 'Master Bedroom', width: 4.7, length: 3.6 }]);
  });

  it('joins a name printed over two lines and puts back a lost point in "291m"', () => {
    const rooms = roomsFromWords([
      w('Dining', 144, 198, 78, 24), w('Room', 148, 224, 70, 19),
      w('3.17mx', 117, 244, 70, 29), w('291m', 195, 248, 54, 16),
      w('(10\'5"', 128, 269, 49, 17), w('x', 185, 273, 8, 11), w('9\'7")', 200, 269, 39, 17),
    ], { width: 1650, height: 745 });
    expect(rooms).toMatchObject([{ name: 'Dining Room', width: 3.17, length: 2.91 }]);
  });

  it('keeps a wall misread as a tall letter from moving a name onto the imperial line', () => {
    const rooms = roomsFromWords([
      w('Bedroom', 1005, 201, 111, 20), w('2', 1126, 201, 12, 20),
      w('I', 1313, 222, 286, 235),
      w('3.20m', 1006, 226, 54, 16), w('x', 1068, 231, 7, 10), w('3.58m', 1084, 226, 53, 16),
      w('(10\'6"', 1010, 246, 66, 17), w('x', 1066, 242, 10, 28), w('11\'9")', 1085, 246, 49, 18),
    ], { width: 1650, height: 745 });
    expect(rooms).toMatchObject([{ name: 'Bedroom 2', width: 3.2, length: 3.58 }]);
  });

  it('prefers the metric size to an imperial one whose inch marks OCR dropped', () => {
    // "8'4 x 6'5" came back as "84x65": read as 8.4 x 6.5 m, a 55 m² bathroom,
    // and the bathroom's real size then went to the dining room.
    const rooms = roomsFromWords([
      w('[BATHROOM|', 642, 460, 89, 12), w('84x65', 658, 478, 58, 12),
      w('2.6m', 643, 495, 59, 12), w('x', 683, 491, 8, 24), w('2.0m', 708, 495, 21, 12),
      w('DINING', 436, 503, 73, 16), w('ROOM', 516, 503, 63, 16),
      w("11'9x", 465, 526, 53, 17), w("10'", 526, 526, 25, 17),
      w('3.6m', 450, 549, 45, 17), w('x', 502, 554, 11, 11), w('3.0m', 519, 549, 46, 17),
    ], { width: 1414, height: 2000 });
    expect(rooms.map((r) => `${r.name} ${r.width}x${r.length}`)).toEqual(['Bathroom 2.6x2', 'Dining Room 3.6x3']);
  });

  it('ignores a door and window schedule, door sizes included', () => {
    // An ArchiCAD "All Openings Schedule": each opening's width x height in a
    // row of far-apart cells, with the room it opens from in the row above.
    const sizes = ['5,216×2,800', '5,810×3,100', '900×2,400', '900×2,400', '900×2,400', '1,027×3,100', '1,670×3,100', '5,378×3,100'];
    const rooms = ['Master Bedroom', 'Lounge', 'Passage', 'Passage', 'Lobby', 'Entrance Hall', 'Entrance Hall', 'Lounge'];
    const words = [
      ...sizes.map((t, i) => w(t, 100 + i * 120, 100, 30, 4)),
      ...rooms.flatMap((t, i) => t.split(' ').map((part, k) => w(part, 100 + i * 120 + k * 22, 94, 20, 4))),
    ];
    expect(roomsFromWords(words, IMAGE)).toEqual([]);
  });

  it('does not read an unmarked three-digit number as metres', () => {
    expect(roomsFromWords([w('KITCHEN', 100, 100), w('291 x 317', 100, 130)], IMAGE)).toEqual([]);
  });
});

it('preserves combined names and matches area stamps on both floors', () => {
  const areas = areasFromWords([
    w('Lounge', 100, 100), w('/', 180, 100), w('Dining', 200, 100), w('19.2 m²', 145, 130),
    w('Kitchen/Dining', 500, 100), w('35 m²', 550, 130),
    w('Landing', 100, 300), w('8.5 m²', 100, 330),
    w('Utility', 500, 300), w('10 m²', 500, 330),
    w('Conservatory', 100, 500), w('13.2 m²', 100, 530),
  ], IMAGE);
  expect(areas.map(r => [r.name, r.area])).toEqual([
    ['Lounge / Dining', 19.2], ['Kitchen/Dining', 35], ['Landing', 8.5],
    ['Utility', 10], ['Conservatory', 13.2],
  ]);
});
