/** 验证文本和结构化数据的差异对比。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  compareDiff,
  MAX_DIFF_LENGTH,
  MAX_DIFF_LINES
} from "../../.vitepress/theme/toolbox/diff/utils/diff.ts";

/**
 * 从对齐后的差异行还原左右两侧原文，跳过只为另一侧保留的占位。
 * @param result 待验证的文本对比结果。
 * @returns 依次包含修改前后原始行数组的二元组。
 */
const sides = result => {
  return [
    result.rows.filter(row => {
      return row.left;
    }).map(row => {
      return row.left.text;
    }),
    result.rows.filter(row => {
      return row.right;
    }).map(row => {
      return row.right.text;
    })
  ];
};

test("code diff aligns equal lines and paired replacements, preserving real side line numbers", () => {
  const result = compareDiff("alpha\nold\ncommon\nremove\nlast", "alpha\nnew\ncommon\nlast\nadded");

  assert.deepEqual(result.rows.map(row => {
    return row.kind;
  }), [
    "equal",
    "change",
    "equal",
    "remove",
    "equal",
    "add"
  ]);
  assert.equal(result.added, 2);
  assert.equal(result.removed, 2);
  assert.equal(result.changed, 1);
  assert.equal(result.identical, false);
  assert.deepEqual(
      result.rows.map(row => {
        return [
          row.left?.number ?? null,
          row.right?.number ?? null
        ];
      }),
      [
        [
          1,
          1
        ],
        [
          2,
          2
        ],
        [
          3,
          3
        ],
        [
          4,
          null
        ],
        [
          5,
          4
        ],
        [
          null,
          5
        ]
      ]
  );
  assert.deepEqual(sides(result), [
    [
      "alpha",
      "old",
      "common",
      "remove",
      "last"
    ],
    [
      "alpha",
      "new",
      "common",
      "last",
      "added"
    ]
  ]);
});

test("empty files, whitespace, CRLF and terminal newline have consistent code diff semantics", () => {
  assert.deepEqual(compareDiff("", ""), {
    rows: [],
    added: 0,
    removed: 0,
    changed: 0,
    identical: true,
    leftLineCount: 0,
    rightLineCount: 0
  });
  assert.equal(compareDiff("", "x").rows[0].kind, "add");
  assert.equal(compareDiff("x", "").rows[0].kind, "remove");
  assert.equal(compareDiff("x\r\n\r\ny\r\n", "x\n\ny\n").identical, true);
  assert.equal(compareDiff(" x", "x").identical, false);
  const newline = compareDiff("x", "x\n");

  assert.equal(newline.added, 1);
  assert.equal(newline.rows[1].right.text, "");
  assert.equal(newline.rows[1].right.number, 2);
  assert.deepEqual(sides(compareDiff("a\n\nb", "\n\na")), [
    [
      "a",
      "",
      "b"
    ],
    [
      "",
      "",
      "a"
    ]
  ]);
});

test("intraline highlights keep original text and never split Unicode surrogate pairs", () => {
  const [
    row
  ] = compareDiff("const name = \"中文 🧪 A\";", "const name = \"中文 😃 B\";").rows;

  assert.equal(row.kind, "change");

  for (const side of [
    row.left,
    row.right
  ]) {
    assert.equal(side.parts.map(part => {
      return part.text;
    }).join(""), side.text);
  }

  assert.deepEqual(row.left.parts.filter(part => {
    return part.changed;
  }), [
    {
      text: "🧪 A",
      changed: true
    }
  ]);
  assert.deepEqual(row.right.parts.filter(part => {
    return part.changed;
  }), [
    {
      text: "😃 B",
      changed: true
    }
  ]);
  const [
    inserted
  ] = compareDiff("let x = 1", "let x = 12").rows;

  assert.deepEqual(inserted.right.parts.filter(part => {
    return part.changed;
  }), [
    {
      text: "2",
      changed: true
    }
  ]);
  assert.deepEqual(compareDiff("a", "").rows[0].left, {
    number: 1,
    text: "a"
  });
});

test("JSON diff canonicalizes object key order, nested arrays, strings and equivalent decimal spellings", () => {
  const left = "{\"z\":[{\"b\":1,\"a\":true},null],\"a\":\"测试\\uD83D\\uDE03\",\"n\":1.000e+2}";

  const right = "{ \"n\": 100, \"a\": \"测试😃\", \"z\": [ { \"a\": true, \"b\": 1 }, null ] }";

  const result = compareDiff(left, right, {
    mode: "json"
  });

  assert.equal(result.identical, true);
  assert.ok(result.rows.every(row => {
    return row.kind === "equal";
  }));
  assert.equal(result.rows[1].left.text, "  \"a\": \"测试😃\",");
  assert.equal(compareDiff("[1,2]", "[2,1]", {
    mode: "json"
  }).identical, false);
  assert.equal(compareDiff("true", "\"true\"", {
    mode: "json"
  }).identical, false);
  assert.equal(compareDiff("-0.000", "0e-999", {
    mode: "json"
  }).identical, true);
});

test("JSON numbers retain decimal precision outside JavaScript safe integer and finite number ranges", () => {
  for (const [
    a,
    b
  ] of [
      [
        "9007199254740992",
        "9007199254740993"
      ],
      [
        "0.000000000000000000000001",
        "0.000000000000000000000002"
      ],
      [
        "1e+500",
        "2e+500"
      ],
      [
        "1.00000000000000000000001",
        "1.00000000000000000000002"
      ]
    ]) {
    assert.equal(compareDiff(a, b, {
      mode: "json"
    }).identical, false);
  }

  assert.equal(compareDiff("0.000000000000000000000001", "1e-24", {
    mode: "json"
  }).identical, true);
  assert.equal(compareDiff("5000000000000000000000", "5e21", {
    mode: "json"
  }).identical, true);
  assert.equal(compareDiff("1234.5600", "123456e-2", {
    mode: "json"
  }).identical, true);
});

test("JSON prototype-like keys stay inert and syntax errors identify the offending side", () => {
  const left = "{\"constructor\":1,\"__proto__\":{\"test\":true},\"one\":{}}";

  const right = "{\"one\":{},\"__proto__\":{\"test\":true},\"constructor\":1}";

  assert.equal(compareDiff(left, right, {
    mode: "json"
  }).identical, true);
  assert.equal(Object.hasOwn(Object.prototype, "test"), false);
  assert.throws(() => {
    return compareDiff("{", "{}", {
      mode: "json"
    });
  }, /原始 JSON/);

  for (const input of [
    "{\"x\":}",
    "{\"x\":1,}",
    "[1,]",
    "01",
    "truefalse",
    "\"\\q\"",
    "{\"x\":1,\"x\":2}"
  ]) {
    assert.throws(() => {
      return compareDiff("{}", input, {
        mode: "json"
      });
    }, /修改后 JSON/, input);
  }

  assert.throws(() => {
    return compareDiff("{\"a\":1,\"\\u0061\":2}", "{}", {
      mode: "json"
    });
  }, /重复键/);
});

test("input, normalized JSON and algorithm costs are bounded without silently truncating data", () => {
  assert.throws(() => {
    return compareDiff("x".repeat(MAX_DIFF_LENGTH + 1), "");
  }, /字符/);
  assert.throws(() => {
    return compareDiff("", "\n".repeat(MAX_DIFF_LINES));
  }, /行/);
  assert.throws(() => {
    return compareDiff("[]", `[${"1,".repeat(MAX_DIFF_LINES)}0]`, {
      mode: "json"
    });
  }, /格式化后的内容过大/);
  assert.throws(() => {
    return compareDiff("[]", `${"[".repeat(102)}0${"]".repeat(102)}`, {
      mode: "json"
    });
  }, /嵌套/);
  assert.throws(() => {
    return compareDiff("0", `1e${"9".repeat(1025)}`, {
      mode: "json"
    });
  }, /指数过长/);

  const a = Array.from({
    length: MAX_DIFF_LINES
  }, (_value, i) => {
    return `before ${i}`;
  }).join("\n");

  const b = Array.from({
    length: MAX_DIFF_LINES
  }, (_value, i) => {
    return `after ${i}`;
  }).join("\n");

  const large = compareDiff(a, b);

  assert.equal(large.rows.length, MAX_DIFF_LINES);
  assert.equal(large.changed, MAX_DIFF_LINES);
  assert.equal(large.rows.at(-1).right.number, MAX_DIFF_LINES);
});

test("diff reconstructs every original code line in order, including repeated and moved lines", () => {
  const fixtures = [
    [
      "a\na\nb\na",
      "a\nb\na\na"
    ],
    [
      "q\nr\ns\nt",
      "r\nq\nt\ns"
    ],
    [
      "\n".repeat(3),
      "\n"
    ],
    [
      "a\nb\nc\nd\ne",
      "x\nb\nc\ny\nx\ne"
    ],
    [
      "one\ntwo",
      "one\ninserted\ntwo"
    ]
  ];

  for (const [
    before,
    after
  ] of fixtures) {
    const result = compareDiff(before, after);

    assert.deepEqual(sides(result), [
      before.split("\n"),
      after.split("\n")
    ]);

    for (const side of [
      "left",
      "right"
    ]) {
      const lines = result.rows.filter(row => {
        return row[side];
      }).map(row => {
        return row[side].number;
      });

      assert.deepEqual(lines, Array.from({
        length: lines.length
      }, (_value, index) => {
        return index + 1;
      }));
    }

    const {
      rows
    } = result;

    assert.equal(result.added, rows.filter(row => {
      return row.kind === "change" || row.kind === "add";
    }).length);
    assert.equal(result.removed, rows.filter(row => {
      return row.kind === "change" || row.kind === "remove";
    }).length);
  }
});
