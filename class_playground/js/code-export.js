CP.exports = {
  markdown(files, lang) {
    if (files.some((f) => f.errors.length))
      throw Error("生成エラーを解消してください");
    return files
      .map((f) => {
        const fence = "`".repeat(
          Math.max(
            3,
            ...Array.from(f.code.matchAll(/`+/g), (m) => m[0].length + 1),
          ),
        );
        return (
          "## " + f.filename + "\n\n" + fence + lang + "\n" + f.code + fence
        );
      })
      .join("\n\n");
  },
  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const field = document.createElement("textarea");
      field.value = text;
      field.style.position = "fixed";
      field.style.left = "-200vw";
      document.body.append(field);
      try {
        field.select();
        if (!document.execCommand("copy"))
          throw Error("クリップボードへのアクセスを確認してください");
      } finally {
        field.remove();
      }
    }
  },
  save(file) {
    if (file.errors.length) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([file.code], { type: "text/plain;charset=utf-8" }),
    );
    a.download = file.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  },
};
