// Visits V2 checks that run inside its deployed preview. Paste preview-e2e.js first, then this, then (the admin part needs a closed Jordan visit on device TEST-P2V-IMEI-<number>): P2.run("tech", "<number>") or P2.run("admin", "<number>"). TEST database only.
globalThis.P2 = (() => {
  const { out, step, until, click, set, find, text, sleep, $ } = P1, st = (globalThis.P2state ??= {});
  const nav = async (n) => { $("aside a").find((a) => a.innerText.includes(n)).click(); await sleep(1500); };
  const list = async () => { await nav("Earlier visits"); await until(() => /TEST-VC4-IMEI-/.test(text()), "the visits list"); await sleep(500); };
  const open = async (t) => { await list(); const r = await until(() => $("tbody tr").find((x) => x.innerText.includes(t)), "row " + t); r.querySelector("a").click(); await until(() => /Status history/.test(text()), "the visit"); await sleep(400); };
  const said = (t) => until(() => text().includes(t), "message " + t);
  const parts = {
    async tech(S) {
      await step("The list shows the sample visits", async () => { await list(); return true; });
      await step("There is no second way to record a visit", async () => { await list(); return !find(/new visit|add visit/i).length && find("Go to Issues").length === 1; });
      await step("Another technician's visit: no Edit button, and the reason is shown", async () => { await open("TEST-VC4-IMEI-0008"); return !find("Edit").length && /Only the visit's technician or an Admin can edit it|editing window|24/i.test(text()); });
      await step("Technician has no Admin actions and no Recycle bin", async () => { const a = /Admin actions/.test(text()); await list(); return !a && !find("Recycle Bin").length; });
    },
    async admin(S) {
      const I = "TEST-P2V-IMEI-" + S;
      const jordan = async () => { await list(); const r = $("tbody tr").filter((x) => x.innerText.includes(I)); for (const x of r) if (/jordan|yes|monitoring|closed/i.test(x.innerText)) { x.querySelector("a").click(); await until(() => /Status history/.test(text()), "the visit"); await sleep(400); if (/Updates and Jordan Team responses/.test(text())) return true; await list(); } throw new Error("no Jordan visit"); };
      await step("Reopen a closed Jordan report, then confirm the resolution and close it", async () => { await jordan(); await click("Reopen report"); await said("Reopened for a new 30-day"); await click("Confirm resolution"); await said("Resolution confirmed."); await click("Close report"); await said("Report closed."); return true; });
      await step("Closing without resolution needs a reason", async () => { await click("Reopen report"); await said("Reopened for a new 30-day"); await until(() => find("Close administratively").length, "the button"); const off = find("Close administratively")[0].disabled; set($("[aria-label='Closure reason']")[0], "TEST preview check"); await sleep(200); await click("Close administratively"); await said("Closed administratively."); return off; });
      await step("Admin edits the technician's visit; status steps are hidden while editing", async () => { await click("Edit"); if (/Admin actions/.test(text())) return [false, "Admin actions shown"]; set(await until(() => $("[name=general_note]")[0], "the note"), "TEST preview admin edit " + S); await sleep(150); await click("Save"); await until(() => text().includes("admin edit " + S) && !$("[name=general_note]")[0], "the new note"); return true; });
      await step("Recycle bin: move there, find it, restore it", async () => { await click("Move to Recycle Bin"); await click("Move to Recycle Bin", $("[role=dialog]").at(-1)); await said("Moved to the Recycle Bin."); await list(); await click("Recycle Bin", document.querySelector("main")); const r = await until(() => $("tbody tr").find((x) => x.innerText.includes(I)), "the visit in the bin"); await click("Restore", r); await until(() => !$("tbody tr").some((x) => x.innerText.includes(I)), "the visit to leave the bin"); return true; });
    },
  };
  return { out, async run(part, S) { out.length = 0; await parts[part](S); await step("Only the Test database was used", () => { const h = [...new Set(performance.getEntriesByType("resource").map((e) => new URL(e.name).host).filter((x) => /supabase/.test(x)))]; return [h.join() === "lrtwncgxqtblagfttqgo.supabase.co", h.join()]; }); out.push("DONE"); return out; } };
})();
