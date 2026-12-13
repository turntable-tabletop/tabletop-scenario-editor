(function () {
  "use strict";
  Arena.Maps = [
    {
      id: "ruins", name: "Ruined Courtyard",
      rows: [
        "................",
        "................",
        "......##........",
        "......#.....~~..",
        "...........~~~..",
        "..##.......~~...",
        "..#.............",
        "........#.......",
        "....~~..##...#..",
        "...~~~...==..#..",
        "................",
        "................"
      ]
    },
    {
      id: "ruins-night", name: "Ruined Courtyard at night (dark)", light: "dark",
      rows: [
        "................",
        "................",
        "......##........",
        "......#.....~~..",
        "...........~~~..",
        "..##.......~~...",
        "..#.............",
        "........#.......",
        "....~~..##...#..",
        "...~~~...==..#..",
        "................",
        "................"
      ]
    },
    {
      id: "field", name: "Open Field",
      rows: [
        "................",
        "................",
        "................",
        "................",
        ".......~~.......",
        "......~~~~......",
        "......~~~~......",
        ".......~~.......",
        "................",
        "................",
        "................",
        "................"
      ]
    },
    {
      id: "chokepoint", name: "Chokepoint (20 ft ceiling)", ceiling: 20,
      rows: [
        "........#.......",
        "........#.......",
        "........#.......",
        "........#.......",
        "........#.......",
        "................",
        "................",
        "........#.......",
        "........#.......",
        "........#.......",
        "........#.......",
        "........#......."
      ]
    },
    {
      id: "river", name: "River and Chasm",
      rows: [
        "......ww........",
        "......www.......",
        ".......ww...~~..",
        ".......www..~...",
        "........ww......",
        "..~.....ww......",
        "........ww......",
        "...oo..www......",
        "..ooo..ww....#..",
        "..oo..www...##..",
        "......ww........",
        ".....www........"
      ]
    },
    {
      id: "forest", name: "Forest Clearing", theme: "wilderness",
      legend: { "T": ["low", "bush"], "R": ["wall", "tree"], "D": ["wall", "dead-tree"], "L": ["low", "log"], "S": ["low", "stump"] },
      rows: [
        "RR.TRR....TTRR.R",
        "RR..RR..D...RR..",
        "T..............T",
        "S.............RR",
        "....LLL.......RR",
        "..S.........~~.T",
        "T..........~www.",
        "RR.........wwww.",
        "RR..........ww~.",
        "..T.....S......T",
        "TT..RR...TT..RR.",
        "TT..RR.R.TT..RR."
      ]
    },
    {
      id: "village", name: "Village Square", theme: "urban",
      legend: { "F": ["low", "fence"], "J": ["difficult", "junk"], "B": ["difficult", "broken-pavement"], "g": ["floor", "grass"],
        "U": ["low", "fountain"], "M": ["low", "stall"], "V": ["low", "well"], "b": ["low", "barrel"], "c": ["low", "crate"] },
      rows: [
        "####.###..###Fgg",
        "####.###..###Fgg",
        ".............FFF",
        "......UU........",
        ".b....UU.....J..",
        "cMM.........V...",
        "cMM..B..........",
        "...BBB......MMb.",
        ".....~~.....MMc.",
        "###.....###.####",
        "###.....###.####",
        "###.....###.####"
      ]
    },
    {
      id: "tavern", name: "Tavern", theme: "indoors", ceiling: 10,
      legend: { "t": ["low", "table"], "h": ["low", "chair"], "k": ["floor", "carpet"], "e": ["low", "counter"],
        "b": ["low", "barrel"], "x": ["low", "crate"], "P": ["wall", "fireplace"] },
      rows: [
        "#####P##########",
        "#.......bbb#xxb#",
        "#.hh.......+x..#",
        "#.tt....eee#...#",
        "#.hh.......#..b#",
        "#..........#.xx#",
        "#...kkkk...#####",
        "#.h.kkkk...h.h.#",
        "#.t.kkkk...t.t.#",
        "#.h.kkkk...h.h.#",
        "#~.............#",
        "#######++#######"
      ]
    },
    {

      id: "cave", name: "Cave", theme: "underground", ceiling: 20, light: "dark",
      legend: { "f": ["light", { type: "campfire" }], "T": ["light", { type: "torch", on: "wall" }] },
      rows: [
        "######....######",
        "##T#.......#####",
        "##.....~~....###",
        "#...........o.##",
        "#..~~......oo..#",
        "##.........ooo.#",
        "#.......f......#",
        "#...ww......~~.#",
        "##.wwww.......##",
        "##wwwww.....T###",
        "###ww.....######",
        "######....######"
      ]
    },
    {
      id: "crossing", name: "River Crossing", theme: "wilderness",
      legend: { "R": ["wall", "tree"], "T": ["low", "bush"], "P": ["floor", "bridge"], "X": ["difficult", "bridge-broken"], "Q": ["floor", "bridge-stone"] },
      rows: [
        "RR.....www......",
        "RR.....www...T..",
        "......www.......",
        ".....PPXPP......",
        "......www....RR.",
        ".T.....www...RR.",
        ".......www......",
        "........www.....",
        ".......QQQQQ....",
        ".......QQQQQ....",
        "..R.....www.....",
        "........www...T."
      ]
    },
    {

      id: "guardhouse", name: "Guardhouse (doors)", theme: "indoors", ceiling: 10,
      legend: {
        "t": ["low", "table"], "b": ["low", "barrel"], "c": ["low", "crate"],
        "P": ["portcullis", { material: "iron", winch: "b" }],
        "S": ["door", { material: "stone", locked: true, lock: "good" }],
        "G": ["door", { material: "glass" }],
        "B": ["door", { barred: "a" }],
        "M": ["door", { material: "metal", locked: true, lock: "superior" }]
      },
      rows: [
        "################",
        "#bb....#......c#",
        "#b.....#.......#",
        "#......+.......#",
        "#......#..tt...#",
        "#P#S####.......#",
        "#......#.......#",
        "#......####G####",
        "#......B.......#",
        "#......#......c#",
        "#......M.....cc#",
        "################"
      ]
    },
    {

      id: "siege", name: "Castle Gate (siege weapons)", theme: "wilderness", roundCorners: true,
      legend: {
        "P": ["portcullis", { material: "iron", winch: "b", look: "cobble" }],
        "R": ["siege", { type: "ram", facing: "e", look: "path" }], "N": ["siege", { type: "mangonel", facing: "e" }],
        "t": ["siege", { type: "trebuchet", facing: "e" }], "B": ["siege", { type: "ballista", facing: "e" }],
        "m": ["low", "merlons", 20], "k": ["floor", "wall-walk", 20],
        "S": ["floor", "stairs", 15], "T": ["floor", "stairs", 10], "U": ["floor", "stairs", 5],
        "K": ["wall", "roof"], "c": ["floor", "cobble"], "p": ["floor", "path"],
        "Q": ["wall", "tree"], "s": ["low", "bush"], "b": ["low", "barrel"], "x": ["low", "crate"], "V": ["low", "well"]
      },
      rows: [
        "QQ............QQ..........QQ..s.",
        "QQ.....s......QQ..........QQ....",
        "....................mmmmmmmmmmmm",
        "....N...............mkkkkkkkkkkk",
        "....................mkccccSccccc",
        ".........B..........mkcbbcTcKKKK",
        "s.................mmkkcxccUcKKKK",
        "..................mkkkccccccKKKK",
        "..................mmmkccccccKKKK",
        "......ppppppppppppRpPccccccccccc",
        "ppppppppppppppppppppPccccccccVcc",
        "pppppppp..........mmmkccccccKKKK",
        "..................mkkkccccccKKKK",
        "..................mmkkccccUcKKKK",
        "...t.........s......mkcxbcTcKKKK",
        ".s..................mkccccSccccc",
        "....................mkkkkkkkkkkk",
        "..........QQ........mmmmmmmmmmmm",
        "..........QQ....s...............",
        ".......................s.....s.."
      ]
    },
    { id: "blank", name: "Blank floor", width: 16, height: 12 }
  ];
})();
