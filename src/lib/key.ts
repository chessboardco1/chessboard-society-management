/** A fresh key for one form, so sending it twice saves it once. crypto.randomUUID is missing on phones that open the app over plain http. */
export const newKey = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
