// Resizing, uploading and previewing pictures. Redrawing a picture in the browser also drops
// its metadata, such as where a photo was taken.

import { h } from "./h.js";

const KINDS = {
  images: { width: 1600, height: 2400, type: "image/jpeg", extension: "jpg" },
  logos: { width: 800, height: 800, type: "image/png", extension: "png" }, // PNG keeps transparency
};
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
// Leaves room under the server's limit once turned into base64.
const MAX_BYTES = 1_300_000;

export function fit(width, height, maxWidth, maxHeight) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const percent = (value) => Math.min(100, Math.max(0, Math.round(value)));
export const focusAt = (x, y, width, height) => `${percent((x / width) * 100)}% ${percent((y / height) * 100)}%`;
export function parseFocus(value) {
  const match = /^(\d{1,3})% (\d{1,3})%$/.exec(value ?? "");
  return match ? [percent(+match[1]), percent(+match[2])] : null;
}

// Where the admin can load a picture from, or "" if it can't.
export function previewUrl(path) {
  if (/^https:\/\//i.test(path ?? "")) return path;
  return /^assets\/(images|logos)\/[^/]+$/.test(path ?? "") ? `/media/${path}` : "";
}

async function shrink(file, kind) {
  if (!ACCEPTED.includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP picture.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("That file couldn't be read as a picture.");
  }
  let { width, height } = fit(bitmap.width, bitmap.height, kind.width, kind.height);
  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d");
    if (kind.type === "image/jpeg") {
      context.fillStyle = "#fff"; // JPEG has no transparency, and would turn it black
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise((done) => canvas.toBlob(done, kind.type, 0.85));
    if (blob && blob.size <= MAX_BYTES) return blob;
    width = Math.max(1, Math.round(width * 0.8));
    height = Math.max(1, Math.round(height * 0.8));
  }
  throw new Error("That picture couldn't be made small enough.");
}

const base64 = (blob) =>
  new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

// Saving waits for uploads, so a picture can't be left out of the draft by saving too soon.
export const uploads = { pending: 0 };
const announce = (step) => {
  uploads.pending += step;
  dispatchEvent(new Event("uploads"));
};

export async function upload(file, folder) {
  announce(1);
  try {
    const data = await base64(await shrink(file, KINDS[folder]));
    const query = new URLSearchParams({ folder, name: file.name });
    const res = await fetch(`/api/uploads?${query}`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: data });
    const result = await res.json().catch(() => null);
    if (!res.ok || !result) throw new Error(result?.error ?? "The upload failed. Reload the page and try again.");
    return result.path;
  } finally {
    announce(-1);
  }
}

// The button and thumbnail beside a picture's path.
export function pictureTools(input, folder, { thumbnail = true } = {}) {
  const note = h("p", { className: "hint", role: "status" });
  const image = h("img", { className: "thumb", alt: "", hidden: true });
  image.addEventListener("error", () => {
    image.hidden = true;
    note.textContent = "No picture found at this path.";
  });
  const show = () => {
    const url = previewUrl(input.value.trim());
    note.textContent = "";
    image.hidden = !thumbnail || !url;
    if (thumbnail && url) image.src = url;
  };

  const chooser = h("input", {
    type: "file",
    accept: ACCEPTED.join(","),
    hidden: true,
    onchange: async () => {
      const [file] = chooser.files;
      chooser.value = "";
      if (!file) return;
      note.textContent = "Uploading…";
      button.disabled = true;
      try {
        const path = await upload(file, folder);
        if (!input.isConnected) return; // the form was redrawn meanwhile
        input.value = path;
        input.dispatchEvent(new Event("input"));
        input.dispatchEvent(new Event("change"));
        note.textContent = "Uploaded. Save the draft to keep it.";
      } catch (error) {
        note.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    },
  });
  const button = h("button", { type: "button", onclick: () => chooser.click() }, "Upload picture");
  input.addEventListener("change", show);
  const tools = h("div", { className: "picture-tools" }, image, button, chooser, note);
  show();
  return tools;
}

// Click the part of a picture to keep in view, and see the 16:9 crop the cards will use.
export function focusPicker(read, write) {
  const full = h("img", { alt: "The picture to choose a focus on" });
  const marker = h("span", { className: "marker", ariaHidden: "true" });
  const cropped = h("img", { alt: "How the card will crop it" });
  const note = h("p", { className: "hint" });
  const set = (focus) => {
    write(focus);
    update();
  };
  const target = h(
    "button",
    {
      type: "button",
      className: "picker",
      ariaLabel: "Set focus: click a point, or nudge with the arrow keys",
      onclick: (event) => {
        if (!event.detail) return; // pressed from the keyboard: there is no point to use
        const box = full.getBoundingClientRect();
        set(focusAt(event.clientX - box.left, event.clientY - box.top, box.width, box.height));
      },
      onkeydown: (event) => {
        const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
        if (!step) return;
        event.preventDefault();
        const [x, y] = parseFocus(read().focus) ?? [50, 0];
        set(focusAt(x + step[0], y + step[1], 100, 100));
      },
    },
    full,
    marker
  );
  const reset = h("button", { type: "button", onclick: () => set("") }, "Reset focus");
  const root = h(
    "div",
    { className: "focus" },
    h("div", { className: "focus-pictures" }, target, h("div", { className: "crop" }, cropped)),
    note,
    reset
  );

  function update() {
    const { src, focus } = read();
    const url = previewUrl(src);
    root.hidden = !url;
    if (!url) return;
    if (full.getAttribute("src") !== url) {
      full.src = url;
      cropped.src = url;
    }
    const point = parseFocus(focus);
    marker.hidden = !point;
    if (point) {
      marker.style.left = `${point[0]}%`;
      marker.style.top = `${point[1]}%`;
    }
    // Without a focus the site keeps the top of the picture.
    cropped.style.objectPosition = point ? focus : "50% 0%";
    reset.disabled = !focus;
    note.textContent = point ? `Focus: ${focus}` : "No focus set, so the top is kept. Click the part to keep in view.";
  }
  update();
  return { element: root, update };
}
