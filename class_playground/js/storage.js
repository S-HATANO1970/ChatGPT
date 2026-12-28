CP.storage = {
  key: "class-playground.v1",
  parse(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw Error("JSON を解析できません");
    }
    CP.validate(data);
    return data;
  },
  load() {
    const text = localStorage.getItem(this.key);
    return text === null ? CP.project() : this.parse(text);
  },
  save(p) {
    localStorage.setItem(this.key, JSON.stringify(p));
  },
  download(p) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(p, null, 2)], { type: "application/json" }),
    );
    link.download = p.projectName.replace(/[\\/:*?"<>|]/g, "_") + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  },
};
