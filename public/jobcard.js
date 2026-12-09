/*
 * Cyber I.T Masters — Job Card builder
 * Plain JS (no JSX) so it can be syntax-checked with `node --check`.
 * Depends on jsPDF (window.jspdf.jsPDF), loaded from admin.html.
 *
 * window.CITMJobCard = {
 *   DEPTS, deptFor, buildEntries, pdf, fileName, whatsappText, emailHtml, emailSubject
 * }
 */
(function (w) {
  "use strict";

  var DEPTS = ["Engineer", "Sales", "Management", "Support"];

  /* ── helpers ─────────────────────────────────────────── */
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // jsPDF's built-in fonts only cover Latin-1: normalise anything else.
  function clean(v) {
    return String(v == null ? "" : v)
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-")
      .replace(/→/g, "->")
      .replace(/•/g, "-")
      .replace(/…/g, "...")
      .replace(/[​-‍﻿]/g, "")
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
  }
  function validDate(d) {
    if (!d) return null;
    var x = new Date(d);
    return isNaN(x.getTime()) ? null : x;
  }
  function fmt(d, withTime) {
    var x = validDate(d);
    if (!x) return "-";
    return withTime === false
      ? x.toLocaleDateString("en-ZA")
      : x.toLocaleString("en-ZA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  function safeImage(v) {
    var s = String(v || "");
    var m = /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.exec(s);
    return m ? { data: s, fmt: m[1] === "png" ? "PNG" : "JPEG" } : null;
  }

  /* ── who did it ──────────────────────────────────────── */
  function deptFor(role, type, noteType) {
    if (type === "quote") return "Sales";
    switch (role) {
      case "engineer": return "Engineer";
      case "finance": return "Sales";
      case "super_admin":
      case "operations_manager":
      case "service_manager":
      case "dispatcher": return "Management";
      case "support_agent": return "Support";
    }
    if (noteType === "engineer-note") return "Engineer";
    return "Team";
  }

  /* ── entries ─────────────────────────────────────────── */
  // audience: "client" (sanitised) or "internal" (everything)
  function buildEntries(ticket, audience) {
    var out = [];
    var internal = audience === "internal";
    var tl = Array.isArray(ticket.timeline) ? ticket.timeline : [];
    var notes = Array.isArray(ticket.notes) ? ticket.notes : [];

    tl.forEach(function (e) {
      // Notes are taken from ticket.notes (they carry visibility flags).
      if (e.type === "note") return;
      var clientTypes = { created: 1, status: 1, assignment: 1, parts: 1, quote: 1, signoff: 1, email: 1, jobcard: 1 };
      var visible = !!clientTypes[e.type];
      if (!internal && !visible) return;
      out.push({
        at: e.at,
        dept: deptFor(e.actorRole, e.type),
        actor: e.actorName || e.actorEmail || "System",
        title: e.title || "Ticket updated",
        detail: e.detail || "",
        notified: e.notified || null
      });
    });

    notes.forEach(function (n) {
      var isAction = n.type === "action";
      var isEngNote = n.type === "engineer-note";
      var visible = isEngNote || (isAction && n.clientVisible !== false);
      if (!internal && !visible) return;
      out.push({
        at: n.at,
        dept: isAction && n.dept ? n.dept : deptFor(n.actorRole, "note", n.type),
        actor: n.actorName || n.engineer || n.actorEmail || "Team member",
        title: isAction ? "Action taken" : isEngNote ? "Engineer update" : "Internal note",
        detail: n.txt || "",
        internalOnly: !visible
      });
    });

    out.sort(function (a, b) { return new Date(a.at || 0) - new Date(b.at || 0); });
    return out;
  }

  function partsTotal(ticket) {
    return (ticket.parts || []).reduce(function (a, p) {
      var q = Number(p.qty), c = Number(p.cost);
      return a + (q && c ? q * c : 0);
    }, 0);
  }
  function mins(m) {
    m = Number(m || 0);
    return Math.floor(m / 60) + "h " + (m % 60) + "m";
  }

  /* ── PDF ─────────────────────────────────────────────── */
  function pdf(ticket, opts) {
    opts = opts || {};
    var audience = opts.audience === "internal" ? "internal" : "client";
    var cfg = opts.cfg || {};
    var brand = clean(cfg.bizName || "Cyber I.T Masters");
    var tagline = clean(cfg.tagline || "Professional I.T Solutions");
    var JsPDF = w.jspdf && w.jspdf.jsPDF;
    if (!JsPDF) throw new Error("PDF library not loaded. Check your internet connection and refresh.");

    var doc = new JsPDF({ unit: "mm", format: "a4" });
    var PW = 210, PH = 297, M = 14, CW = PW - M * 2;
    var GREEN = [0, 200, 150], DARK = [5, 8, 16], GREY = [102, 102, 102], LINE = [221, 221, 221], SOFT = [248, 249, 250];
    var y = 0;

    function setC(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function footer() {
      var n = doc.getNumberOfPages();
      for (var i = 1; i <= n; i++) {
        doc.setPage(i);
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.line(M, PH - 14, PW - M, PH - 14);
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); setC([150, 150, 150]);
        doc.text(brand + " | " + tagline + " | " + clean(cfg.email || "") + (cfg.phone ? " | " + clean(cfg.phone) : ""), M, PH - 9);
        doc.text("Page " + i + " of " + n, PW - M, PH - 9, { align: "right" });
        doc.text("Generated " + fmt(new Date()) + (audience === "internal" ? " | INTERNAL - not for client distribution" : ""), M, PH - 5.5);
      }
    }
    function need(h) {
      if (y + h > PH - 18) { doc.addPage(); y = M; }
    }
    function header() {
      doc.setFillColor(DARK[0], DARK[1], DARK[2]);
      doc.rect(0, 0, PW, 30, "F");
      doc.setFillColor(GREEN[0], GREEN[1], GREEN[2]);
      doc.rect(0, 30, PW, 1.4, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(17); setC([255, 255, 255]);
      doc.text(brand, M, 14);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); setC([170, 185, 200]);
      doc.text(tagline, M, 20);
      doc.setFontSize(8);
      doc.text("JOB CARD  |  " + (audience === "internal" ? "INTERNAL COPY" : "CLIENT COPY"), M, 26);
      // reference badge
      var ref = clean(ticket.ref || "");
      doc.setFont("helvetica", "bold"); doc.setFontSize(15);
      var bw = doc.getTextWidth(ref) + 12;
      doc.setFillColor(GREEN[0], GREEN[1], GREEN[2]);
      doc.roundedRect(PW - M - bw, 8, bw, 11, 2, 2, "F");
      setC(DARK);
      doc.text(ref, PW - M - bw / 2, 15.4, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); setC([170, 185, 200]);
      doc.text("Status: " + clean(opts.statusLabel || ticket.status || "-"), PW - M, 25, { align: "right" });
      y = 38;
    }
    function section(title) {
      need(14);
      y += 3;
      doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); setC(DARK);
      doc.text(clean(title).toUpperCase(), M, y);
      doc.setDrawColor(GREEN[0], GREEN[1], GREEN[2]); doc.setLineWidth(0.5);
      doc.line(M, y + 1.5, M + 18, y + 1.5);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.setLineWidth(0.2);
      doc.line(M + 18, y + 1.5, PW - M, y + 1.5);
      y += 6;
    }
    // two-column key/value grid
    function kv(rows) {
      var colW = CW / 2 - 3;
      rows = rows.filter(function (r) { return r && r[1] !== undefined && r[1] !== null && String(r[1]).trim() !== ""; });
      for (var i = 0; i < rows.length; i += 2) {
        var pair = [rows[i], rows[i + 1]].filter(Boolean);
        var lines = pair.map(function (r) { return doc.splitTextToSize(clean(r[1]), colW); });
        var h = Math.max.apply(null, lines.map(function (l) { return l.length; })) * 4.2 + 5;
        need(h);
        pair.forEach(function (r, j) {
          var x = M + j * (colW + 6);
          doc.setFont("helvetica", "bold"); doc.setFontSize(7); setC(GREY);
          doc.text(clean(r[0]).toUpperCase(), x, y);
          doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); setC(DARK);
          doc.text(lines[j], x, y + 4.2);
        });
        y += h;
      }
    }
    function box(text, minH) {
      var lines = doc.splitTextToSize(clean(text) || "-", CW - 6);
      var h = Math.max(minH || 0, lines.length * 4.4 + 6);
      // split long boxes across pages line by line
      var idx = 0;
      while (idx < lines.length) {
        var room = PH - 18 - y - 6;
        if (room < 12) { doc.addPage(); y = M; room = PH - 18 - y - 6; }
        var take = Math.max(1, Math.floor(room / 4.4));
        var chunk = lines.slice(idx, idx + take);
        var bh = chunk.length * 4.4 + 6;
        doc.setFillColor(SOFT[0], SOFT[1], SOFT[2]); doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.roundedRect(M, y, CW, bh, 1.5, 1.5, "FD");
        doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); setC(DARK);
        doc.text(chunk, M + 3, y + 5.5);
        y += bh + 2;
        idx += take;
      }
      void h;
    }

    /* ---------- page 1 ---------- */
    header();

    section("Customer information");
    kv([
      ["Client name", ticket.clientName || ticket.name],
      ["Company", ticket.company],
      ["Phone", ticket.phone],
      ["Email", ticket.email],
      ["Address / site", ticket.address]
    ]);

    section("Ticket information");
    kv([
      ["Ticket reference", ticket.ref],
      ["Service", opts.serviceLabel],
      ["Priority", ticket.priority],
      ["Status", opts.statusLabel || ticket.status],
      ["Logged", fmt(ticket.createdAt)],
      ["Logged by", ticket.loggedBy === "engineer" ? "Engineer: " + (ticket.engineerName || "") : "Customer (self)"],
      ["Assigned engineer", ticket.assignedEngineer || "Unassigned"],
      ["Resolved", ticket.resolvedAt ? fmt(ticket.resolvedAt) : ""],
      ["Closed", ticket.closedAt ? fmt(ticket.closedAt) : ""],
      ["Quotation ref", ticket.quotationRef]
    ]);

    if (ticket.deviceType || ticket.serialNumber || ticket.manufacturer || ticket.modelNumber) {
      section("Device information");
      kv([
        ["Device type", ticket.deviceType],
        ["Manufacturer", ticket.manufacturer],
        ["Model", ticket.modelNumber],
        ["Serial number", ticket.serialNumber],
        ["Operating system", ticket.operatingSystem],
        ["Warranty (at intake)", ticket.warrantyStatus],
        ["Condition on arrival", ticket.conditionOnArrival],
        ["Physical damage", ticket.physicalDamage],
        ["Accessories", ticket.accessories]
      ]);
    }

    section("Problem reported");
    box((ticket.issueTitle || ticket.problemDescription || "-") + (ticket.issueDetail ? "\n\n" + ticket.issueDetail : ""), 14);

    /* ---------- work log ---------- */
    section("Work log - what was actioned");
    var entries = buildEntries(ticket, audience);
    if (!entries.length) {
      box("No actions recorded yet.", 10);
    } else {
      var colDate = 30, colBy = 36, colAct = CW - colDate - colBy;
      need(10);
      doc.setFillColor(240, 240, 240); doc.rect(M, y, CW, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); setC(GREY);
      doc.text("DATE / TIME", M + 2, y + 4);
      doc.text("DONE BY", M + colDate + 2, y + 4);
      doc.text("ACTION", M + colDate + colBy + 2, y + 4);
      y += 6;
      entries.forEach(function (e) {
        var text = clean(e.title) + (e.detail ? "\n" + clean(e.detail) : "");
        if (e.internalOnly) text += "\n[internal]";
        if (audience === "internal" && e.notified) {
          var ch = [];
          if (e.notified.whatsapp) ch.push("WhatsApp");
          if (e.notified.email) ch.push("Email");
          text += "\n[client notified: " + (ch.length ? ch.join(" + ") : "no") + "]";
        }
        var aLines = doc.splitTextToSize(text, colAct - 4);
        var rowH = Math.max(aLines.length * 4 + 3, 10);
        need(rowH);
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
        doc.line(M, y + rowH, M + CW, y + rowH);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8); setC(GREY);
        doc.text(fmt(e.at), M + 2, y + 4.5);
        doc.setFont("helvetica", "bold"); setC(DARK);
        doc.text(clean(e.dept), M + colDate + 2, y + 4.5);
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); setC(GREY);
        doc.text(doc.splitTextToSize(clean(e.actor), colBy - 4).slice(0, 2), M + colDate + 2, y + 8);
        doc.setFontSize(8.5); setC(DARK);
        // first line (title) bold
        doc.setFont("helvetica", "bold");
        doc.text(aLines[0], M + colDate + colBy + 2, y + 4.5);
        doc.setFont("helvetica", "normal");
        if (aLines.length > 1) doc.text(aLines.slice(1), M + colDate + colBy + 2, y + 8.5);
        y += rowH;
      });
      y += 2;
    }

    /* ---------- parts ---------- */
    var parts = ticket.parts || [];
    section("Parts & labour");
    if (!parts.length) {
      box("No parts listed.", 8);
    } else {
      var cN = CW - 22 - 30 - 30;
      need(10);
      doc.setFillColor(240, 240, 240); doc.rect(M, y, CW, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); setC(GREY);
      doc.text("ITEM / PART", M + 2, y + 4);
      doc.text("QTY", M + cN + 2, y + 4);
      doc.text("UNIT (R)", M + cN + 22 + 28, y + 4, { align: "right" });
      doc.text("TOTAL (R)", M + CW - 2, y + 4, { align: "right" });
      y += 6;
      parts.forEach(function (p) {
        var nl = doc.splitTextToSize(clean(p.name || "-"), cN - 4);
        var rh = Math.max(nl.length * 4 + 3, 7);
        need(rh);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9); setC(DARK);
        doc.text(nl, M + 2, y + 4.5);
        doc.text(String(p.qty == null ? "-" : p.qty), M + cN + 2, y + 4.5);
        var c = Number(p.cost), q = Number(p.qty);
        doc.text(c ? c.toFixed(2) : "-", M + cN + 22 + 28, y + 4.5, { align: "right" });
        doc.text(c && q ? (c * q).toFixed(2) : "-", M + CW - 2, y + 4.5, { align: "right" });
        doc.setDrawColor(LINE[0], LINE[1], LINE[2]); doc.line(M, y + rh, M + CW, y + rh);
        y += rh;
      });
      need(8);
      doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); setC(DARK);
      doc.text("TOTAL PARTS: R " + partsTotal(ticket).toFixed(2), M + CW - 2, y + 6, { align: "right" });
      y += 9;
    }

    // time (billable) — shown to the client only when billable time exists
    if (audience === "internal" || Number(ticket.billableMinutes || 0) > 0) {
      section("Time");
      var trows = [["Billable time", mins(ticket.billableMinutes)]];
      if (audience === "internal") {
        trows.unshift(["Total time tracked", mins(ticket.timeTrackedMinutes)]);
        trows.push(["Time entries", String(ticket.timeEntryCount || 0)]);
        var tbe = ticket.timeByEngineer || {};
        var names = Object.keys(tbe);
        if (names.length) trows.push(["By engineer", names.map(function (n) { return n + ": " + mins(tbe[n]); }).join(", ")]);
      }
      kv(trows);
    }

    // workmanship warranty (if recorded on the ticket)
    var ww = ticket.workmanshipWarranty;
    if (ww && ww.expiry) {
      section("Workmanship warranty");
      kv([
        ["Valid from", fmt(ww.start, false)],
        ["Expires", fmt(ww.expiry, false)],
        ["Covers", ww.coverage]
      ]);
    }

    /* ---------- authorisation / sign-off ---------- */
    section("Authorisation & client sign-off");
    var auth = ticket.authorized
      ? "Authorised by " + (ticket.authorisationName || "client") + (ticket.authorisationPosition ? " (" + ticket.authorisationPosition + ")" : "") + " on " + fmt(ticket.authorisationSignedAt)
      : "No authorisation recorded.";
    box(auth, 8);

    var so = ticket.clientSignoff || {};
    need(46);
    var sx = M, sw = CW;
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.roundedRect(sx, y, sw, 40, 1.5, 1.5, "S");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); setC(GREY);
    doc.text("CLIENT ACCEPTANCE", sx + 3, y + 5);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); setC(DARK);
    if (so.signed) {
      doc.text("Name: " + clean(so.clientName || "-"), sx + 3, y + 11);
      doc.text("Position: " + clean(so.clientPosition || "-"), sx + 3, y + 16);
      doc.text("Signed: " + fmt(so.signedAt), sx + 3, y + 21);
      var img = safeImage(so.signatureImage);
      if (img) {
        try { doc.addImage(img.data, img.fmt, sx + sw - 62, y + 6, 56, 28); } catch (e) { /* signature unreadable - skip */ }
      }
    } else {
      doc.setTextColor(150, 150, 150);
      doc.text("Not yet signed off by the client.", sx + 3, y + 12);
      doc.setDrawColor(120, 120, 120);
      doc.line(sx + 3, y + 32, sx + 80, y + 32);
      doc.setFontSize(7.5);
      doc.text("Client signature & date", sx + 3, y + 36);
    }
    y += 44;

    footer();
    return doc;
  }

  function fileName(ticket, audience) {
    return "JobCard_" + String(ticket.ref || "ticket").replace(/[^A-Za-z0-9._-]/g, "") + (audience === "internal" ? "_internal" : "") + ".pdf";
  }

  /* ── message builders ────────────────────────────────── */
  function whatsappText(ticket, cfg) {
    cfg = cfg || {};
    var name = ticket.clientName || ticket.name || "there";
    return (
      "Hello " + name + " 👋\n\n" +
      "Please find the job card for your ticket *" + ticket.ref + "* from *" + (cfg.bizName || "Cyber I.T Masters") + "*.\n\n" +
      "It summarises your details, the issue reported and everything we have done on your ticket.\n\n" +
      "Please quote *" + ticket.ref + "* in any future communication.\n\n" +
      "_" + (cfg.bizName || "Cyber I.T Masters") + " - " + (cfg.tagline || "Professional I.T Solutions") + "_"
    );
  }
  function emailSubject(ticket) {
    return "Job card " + ticket.ref + " - " + (ticket.issueTitle || ticket.problemDescription || "your ticket");
  }
  function emailHtml(ticket, cfg) {
    cfg = cfg || {};
    var name = esc(ticket.clientName || ticket.name || "there");
    return (
      "<div style=\"font-family:Arial,sans-serif;font-size:14px;color:#111;line-height:1.6\">" +
      "<p>Hello " + name + ",</p>" +
      "<p>Please find attached the job card for your ticket <strong>" + esc(ticket.ref) + "</strong>. " +
      "It summarises your details, the issue reported and the work carried out on your ticket.</p>" +
      "<p>Please quote <strong>" + esc(ticket.ref) + "</strong> in any future communication, or simply reply to this email.</p>" +
      "<p>Kind regards,<br/>" + esc(cfg.bizName || "Cyber I.T Masters") + "<br/>" +
      "<span style=\"color:#666\">" + esc(cfg.tagline || "") + (cfg.email ? " | " + esc(cfg.email) : "") + "</span></p></div>"
    );
  }

  w.CITMJobCard = {
    DEPTS: DEPTS,
    deptFor: deptFor,
    buildEntries: buildEntries,
    pdf: pdf,
    fileName: fileName,
    whatsappText: whatsappText,
    emailSubject: emailSubject,
    emailHtml: emailHtml
  };
})(typeof window !== "undefined" ? window : globalThis);
