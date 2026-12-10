const base = (import.meta.env.VITE_API_BASE || "/api").replace(/\/$/, "");
export const imageSource = (image) =>
  image?.startsWith("/api/images/") ? base + image.slice(4) : image;
export const money = (paise) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
export async function api(path, options = {}) {
  const token = sessionStorage.getItem("yume.token");
  const response = await fetch(base + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (response.status === 204) return null;
  const payload = await response
    .json()
    .catch(() => ({ error: "The shop service is unavailable." }));
  if (!response.ok || payload.error) {
    const error = new Error(payload.error || "Request failed.");
    error.status = response.status;
    throw error;
  }
  return payload;
}
export async function uploadImage(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw new Error("Choose a JPG, PNG or WebP image under 5 MB.");
  const { url, params, storage } = await api("/uploads/sign", {
    method: "POST",
  });
  if (storage === "database") {
    const source = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1400 / Math.max(source.width, source.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      canvas
        .getContext("2d")
        .drawImage(source, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL("image/webp", 0.82);
      if (
        !photo.startsWith("data:image/webp;base64,") ||
        photo.length > 1400000
      )
        throw new Error("Choose a smaller photograph or export it as WebP.");
      return { photoData: photo.split(",")[1] };
    } finally {
      source.close();
    }
  }
  const body = new FormData();
  Object.entries(params).forEach(([key, value]) => body.append(key, value));
  body.append("file", file);
  const result = await fetch(url, { method: "POST", body });
  const data = await result.json();
  if (!result.ok)
    throw new Error(data.error?.message || "Image upload failed.");
  return {
    image: data.secure_url,
    upload: {
      public_id: data.public_id,
      version: data.version,
      signature: data.signature,
    },
  };
}
let checkoutScript;
export function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!checkoutScript)
    checkoutScript = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = resolve;
      s.onerror = () => {
        checkoutScript = null;
        s.remove();
        reject(new Error("Unable to load Razorpay. Please try again."));
      };
      document.head.appendChild(s);
    });
  return checkoutScript;
}
