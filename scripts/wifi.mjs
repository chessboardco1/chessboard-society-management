// The addresses a phone on the same Wi-Fi can use for this computer.
import { networkInterfaces } from "node:os";
export const wifi = process.argv.includes("--wifi");
export const phoneAddresses = (port) => Object.entries(networkInterfaces()).filter(([n]) => !/^(lo|utun|bridge|awdl|llw)/.test(n)).flatMap(([, a]) => a).filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")).map((a) => `http://${a.address}:${port}`);
export const sayPhone = (port) => { const a = phoneAddresses(port); console.log(a.length ? `\nOn a phone on the same Wi-Fi, open:  ${a.join("  or  ")}\nAnyone on this Wi-Fi can reach the sign-in page, so use it only on a Wi-Fi you trust.\n` : "\nThis computer is not on a Wi-Fi or network, so a phone cannot reach it.\n"); };
