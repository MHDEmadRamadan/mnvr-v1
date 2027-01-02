// Visits V2 checks that run inside its deployed preview. Paste preview-e2e.js first, then this, then: P2.run("tech", "<number>") or P2.run("admin", "<number>"). TEST database only.
globalThis.P2 = (() => {
  const { out, step, until, click, set, find, text, sleep, $ } = P1, st = (globalThis.P2state ??= {});
  const nav = async (n) => { $("aside a").find((a) => a.innerText.includes(n)).click(); await sleep(1500); };
  const list = async () => { await nav("Visits (new)"); await until(() => /TEST-VC4-IMEI-/.test(text()), "the visits list"); await sleep(500); };
  const open = async (t) => { await list(); const r = await until(() => $("tbody tr").find((x) => x.innerText.includes(t)), "row " + t); r.querySelector("a").click(); await until(() => /Status history/.test(text()), "the visit"); await sleep(400); };
  const fill = async (I, V, jordan, note) => { await list(); await click(/New visit|Add visit/); await until(() => $("input[name=imei]")[0], "the form"); set($("input[name=imei]")[0], I); $(`input[name=is_jordan][value=${jordan}]`)[0].click(); await sleep(150); set($("[name=vehicle_number]")[0], V); set($("[name=general_note]")[0], note); await sleep(150); await click("Save"); };
  const saved = () => until(() => /\/visits\/[0-9a-f-]{36}$/.test(location.pathname) && /Status history/.test(text()), "the saved visit");
  const said = (t) => until(() => text().includes(t), "message " + t);
  const parts = {
    async tech(S) {
      const I = "TEST-P2V-IMEI-" + S, V = "TEST-P2V-VEH-" + S;
      await step("The list shows the sample visits", async () => { await list(); return true; });
      await step("Create: an unknown IMEI asks before creating the device", async () => { await fill(I, V, "no", "TEST preview normal " + S); await until(() => $("[role=dialog][aria-label='Create new device']")[0], "the question"); await click("Create New Device"); await saved(); return /resolved/i.test(text()); });
      await step("Edit: the technician changes their own visit, and the status stays", async () => { await click("Edit"); set(await until(() => $("[name=general_note]")[0], "the note"), "TEST preview normal edited " + S); await sleep(150); await click("Save"); await said("Saved. Status and timers are unchanged."); await until(() => text().includes("edited " + S), "the new note"); return /resolved/i.test(text()); });
      await step("Jordan visit: starts in Monitoring, and an update can be added", async () => { await fill(I, V, "yes", "TEST preview jordan " + S); await saved(); const m = /monitoring/i.test(text()); const u = await until(() => $("[aria-label='New update']")[0], "the update box"); set(u, "TEST update " + S); await sleep(200); await click("Add update"); await said("Update added."); await until(() => text().includes("TEST update " + S), "the update"); return m; });
      await step("Another technician's visit: no Edit button, and the reason is shown", async () => { await open("TEST-VC4-IMEI-0008"); return !find("Edit").length && /Only the visit's technician or an Admin can edit it|editing window|24/i.test(text()); });
      await step("Technician has no Admin actions and no Recycle Bin", async () => { const a = /Admin actions/.test(text()); await list(); return !a && !find("Recycle Bin").length; });
    },
    async admin(S) {
      const I = "TEST-P2V-IMEI-" + S;
      const jordan = async () => { await list(); const r = $("tbody tr").filter((x) => x.innerText.includes(I)); for (const x of r) if (/jordan|yes|monitoring|closed/i.test(x.innerText)) { x.querySelector("a").click(); await until(() => /Status history/.test(text()), "the visit"); await sleep(400); if (/Updates and Jordan Team responses/.test(text())) return true; await list(); } throw new Error("no Jordan visit"); };
      await step("Closing a Jordan report needs a reason", async () => { await jordan(); const b = find("Close administratively")[0], off = b.disabled; set($("[aria-label='Closure reason']")[0], "TEST preview check"); await sleep(200); await click("Close administratively"); await said("Closed administratively."); return off; });
      await step("Reopen starts a new Monitoring period, then confirm and close", async () => { await click("Reopen report"); await said("Reopened for a new 30-day"); await click("Confirm resolution"); await said("Resolution confirmed."); await click("Close report"); await said("Report closed."); return true; });
      await step("Admin edits the technician's visit", async () => { await click("Edit"); set(await until(() => $("[name=general_note]")[0], "the note"), "TEST preview admin edit " + S); await sleep(150); await click("Save"); await until(() => text().includes("admin edit " + S) && !$("[name=general_note]")[0], "the new note"); return true; });
      await step("Recycle bin: move there, find it, restore it", async () => { await click("Move to Recycle Bin"); await click("Move to Recycle Bin", await until(() => $("[role=dialog]")[0], "the question")); await said("Moved to the Recycle Bin."); await list(); await click("Recycle Bin"); const r = await until(() => $("tbody tr").find((x) => x.innerText.includes(I)), "the visit in the bin"); await click("Restore", r); await until(() => !$("tbody tr").some((x) => x.innerText.includes(I)), "the visit to leave the bin"); return true; });
    },
  };
  return { out, async run(part, S) { out.length = 0; await parts[part](S); await step("Only the Test database was used", () => { const h = [...new Set(performance.getEntriesByType("resource").map((e) => new URL(e.name).host).filter((x) => /supabase/.test(x)))]; return [h.join() === "lrtwncgxqtblagfttqgo.supabase.co", h.join()]; }); out.push("DONE"); return out; } };
})();
