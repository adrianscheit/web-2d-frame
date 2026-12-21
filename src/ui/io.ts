/** File import/export helpers (client-side only, no backend). */

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^\w\-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : "frame2d_project";
}

/** `myproject_solved_2026-01-01T12-00-00.json` */
export function solvedFilename(baseName: string, date: Date = new Date()): string {
  const timestamp = date.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `${sanitizeFilename(baseName)}_solved_${timestamp}.json`;
}

export function projectFilename(baseName: string): string {
  return `${sanitizeFilename(baseName)}.json`;
}

export function downloadText(filename: string, text: string, mime = "application/json"): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickTextFile(accept = ".json,application/json"): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const text = await file.text();
        resolve({ name: file.name, text });
      } catch {
        resolve(null);
      }
    });
    document.body.append(input);
    input.click();
  });
}
