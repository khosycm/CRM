/* ============================================================
   Form wizard (langkah demi langkah) - dibagi bersama oleh
   form-daycare/tk/sd/sma/smp.

   Cara pakai:
   - Tandai tiap bagian sebagai langkah: <div class="card wiz-step" data-step-label="Data Anak">
   - Tambah <nav class="wiz-stepper" data-wiz-stepper></nav> (header dibuat otomatis).
   - Tambah kartu Ringkasan berisi <div class="wiz-summary" id="wizSummary"></div>.
   - Tambah <button id="wizPrev"> / <button id="wizNext"> dan submitBtn yang sudah ada.

   Validasi langkah memakai atribut required/pattern bawaan tiap field,
   jadi nama field dan endpoint /api/register tidak berubah.
   ============================================================ */
(function () {
  "use strict";

  var MAX_FILE_SINGLE = 5 * 1024 * 1024;
  var MAX_FILE_TOTAL = 25 * 1024 * 1024;

  function ready(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn);
    } else {
      fn();
    }
  }

  ready(function () {
    var form = document.getElementById("registrationForm");
    if (!form) return;

    var steps = Array.prototype.slice.call(form.querySelectorAll(".wiz-step"));
    if (steps.length < 2) return;

    var stepperHost = form.querySelector("[data-wiz-stepper]");
    var summaryHost = document.getElementById("wizSummary");
    var btnPrev = document.getElementById("wizPrev");
    var btnNext = document.getElementById("wizNext");
    var submitBtn = document.getElementById("submitBtn");

    var current = 0;
    var maxVisited = 0;
    var itemButtons = [];
    var lastIndex = steps.length - 1;

    function stepLabel(i) {
      return steps[i].getAttribute("data-step-label") || "Langkah " + (i + 1);
    }

    /* ---------- bangun header stepper ---------- */
    if (stepperHost) {
      var list = document.createElement("ol");
      list.className = "wiz-list";

      steps.forEach(function (step, i) {
        var li = document.createElement("li");
        li.className = "wiz-item";

        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wiz-item-btn";
        btn.setAttribute("aria-label", "Ke langkah " + (i + 1) + ": " + stepLabel(i));

        var num = document.createElement("span");
        num.className = "wiz-num";
        num.textContent = String(i + 1);

        var label = document.createElement("span");
        label.className = "wiz-label";
        label.textContent = stepLabel(i);

        btn.appendChild(num);
        btn.appendChild(label);
        btn.addEventListener("click", function () {
          if (i <= maxVisited) goTo(i, true);
        });

        li.appendChild(btn);
        list.appendChild(li);
        itemButtons.push(btn);
      });

      var progress = document.createElement("div");
      progress.className = "wiz-progress";
      progress.setAttribute("role", "progressbar");
      progress.setAttribute("aria-valuemin", "1");
      progress.setAttribute("aria-valuemax", String(steps.length));
      var fill = document.createElement("span");
      fill.className = "wiz-progress-fill";
      progress.appendChild(fill);

      var status = document.createElement("p");
      status.className = "wiz-status";
      status.setAttribute("aria-live", "polite");

      stepperHost.appendChild(list);
      stepperHost.appendChild(progress);
      stepperHost.appendChild(status);

      stepperHost.wizFill = fill;
      stepperHost.wizStatus = status;
      stepperHost.wizProgress = progress;
    }

    Array.prototype.forEach.call(form.querySelectorAll(".wiz-step .card-title"), function (title) {
      title.classList.add("wiz-step-title");
      title.setAttribute("tabindex", "-1");
    });

    /* ---------- navigasi ---------- */
    function goTo(i, focusTitle, skipScroll) {
      if (i < 0 || i >= steps.length) return;
      current = i;
      if (i > maxVisited) maxVisited = i;

      steps.forEach(function (step, idx) {
        step.classList.toggle("is-active", idx === i);
      });

      itemButtons.forEach(function (btn, idx) {
        btn.classList.toggle("is-done", idx < i);
        btn.classList.toggle("is-active", idx === i);
        btn.setAttribute("aria-current", idx === i ? "step" : "false");
        btn.disabled = idx > maxVisited;
      });

      if (stepperHost) {
        if (stepperHost.wizFill) {
          stepperHost.wizFill.style.width = ((i + 1) / steps.length) * 100 + "%";
        }
        if (stepperHost.wizProgress) {
          stepperHost.wizProgress.setAttribute("aria-valuenow", String(i + 1));
          stepperHost.wizProgress.setAttribute(
            "aria-valuetext",
            "Langkah " + (i + 1) + " dari " + steps.length
          );
        }
        if (stepperHost.wizStatus) {
          stepperHost.wizStatus.textContent =
            "Langkah " + (i + 1) + " dari " + steps.length + ": " + stepLabel(i);
        }
      }

      if (btnPrev) btnPrev.hidden = i === 0;
      if (btnNext) btnNext.hidden = i === lastIndex;
      if (submitBtn) submitBtn.hidden = i !== lastIndex;

      if (i === lastIndex) buildSummary();

      if (!skipScroll && stepperHost && stepperHost.scrollIntoView) {
        stepperHost.scrollIntoView({ block: "start", behavior: "smooth" });
      }

      if (focusTitle) {
        var target = steps[i].querySelector(".wiz-step-title");
        if (target) {
          try {
            target.focus({ preventScroll: true });
          } catch (err) {
            target.focus();
          }
        }
      }
    }

    /* ---------- validasi ---------- */
    function showError(el, message) {
      el.classList.add("error");
      var box = el.closest ? el.closest(".field") : null;
      var msg = box ? box.querySelector(".err-msg") : null;
      if (msg) {
        if (message) msg.textContent = message;
        msg.style.display = "block";
      }
    }

    function clearErrors(scope) {
      Array.prototype.forEach.call(scope.querySelectorAll(".err-msg"), function (m) {
        m.style.display = "none";
      });
      Array.prototype.forEach.call(
        scope.querySelectorAll(".input.error, .textarea.error, select.error, .file-input.error"),
        function (f) {
          f.classList.remove("error");
        }
      );
    }

    function invalidReason(el) {
      if (el.type === "file") {
        if (!(el.files && el.files.length)) return "Field ini wajib diisi.";
        if (el.files[0].size > MAX_FILE_SINGLE) {
          return "Ukuran file terlalu besar. Maksimal 5MB per file.";
        }
        return null;
      }
      if (el.validity && el.validity.valueMissing) return "Field ini wajib diisi.";
      if (el.checkValidity && !el.checkValidity()) {
        return el.validationMessage || "Isian belum valid.";
      }
      return null;
    }

    function firstInvalid(scope) {
      var found = null;
      Array.prototype.forEach.call(scope.querySelectorAll("[required]"), function (el) {
        if (found || el.disabled) return;
        if (invalidReason(el)) found = el;
      });
      return found;
    }

    function validateScope(scope) {
      clearErrors(scope);
      var first = null;
      var totalSize = 0;

      Array.prototype.forEach.call(scope.querySelectorAll("[required]"), function (el) {
        if (el.disabled) return;
        var reason = invalidReason(el);
        if (reason) {
          showError(el, reason);
          if (!first) first = el;
        }
      });

      Array.prototype.forEach.call(scope.querySelectorAll('input[type="file"]'), function (fi) {
        if (fi.files && fi.files[0]) totalSize += fi.files[0].size;
      });
      if (!first && totalSize > MAX_FILE_TOTAL) {
        var anyFile = scope.querySelector('input[type="file"]');
        if (anyFile) {
          showError(anyFile, "Total ukuran file terlalu besar. Maksimal 25MB untuk semua file.");
          first = anyFile;
        }
      }

      if (first) {
        try {
          first.focus({ preventScroll: true });
        } catch (err) {
          first.focus();
        }
        if (first.scrollIntoView) {
          first.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
      return first;
    }

    function next() {
      if (current >= lastIndex) return;
      if (validateScope(steps[current])) return;
      goTo(current + 1, true);
    }

    function prev() {
      if (current > 0) goTo(current - 1, true);
    }

    if (btnNext) btnNext.addEventListener("click", next);
    if (btnPrev) btnPrev.addEventListener("click", prev);

    form.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      var t = e.target;
      if (!t || t.tagName !== "INPUT") return;
      if (t.type === "file" || t.type === "checkbox" || t.type === "radio") return;
      if (t.type === "submit" || t.type === "button") return;
      if (t.classList && t.classList.contains("flatpickr-input")) return;
      if (current >= lastIndex) return;
      e.preventDefault();
      next();
    });

    /* ---------- penjaga submit ----------
       Listener di document fase capture agar selalu berjalan sebelum
       handler submit bawaan tiap form. Kalau ada langkah yang belum
       valid, submit dibatalkan dan pengguna diarahkan ke langkah itu. */
    document.addEventListener(
      "submit",
      function (e) {
        if (e.target !== form) return;
        for (var i = 0; i < lastIndex; i++) {
          if (firstInvalid(steps[i])) {
            e.preventDefault();
            e.stopPropagation();
            goTo(i, false);
            validateScope(steps[i]);
            return;
          }
        }
      },
      true
    );

    /* ---------- reset (dipicu form.reset() saat sukses) ---------- */
    form.addEventListener("reset", function () {
      maxVisited = 0;
      clearErrors(form);
      if (summaryHost) summaryHost.textContent = "";
      goTo(0, false, true);
    });

    /* ---------- ringkasan ---------- */
    function controlOf(field) {
      var nodes = field.querySelectorAll("input[name], select[name], textarea[name]");
      for (var i = 0; i < nodes.length; i++) {
        if (!nodes[i].disabled) return nodes[i];
      }
      return nodes[0] || null;
    }

    function labelOf(field, control) {
      var labels = Array.prototype.slice.call(field.querySelectorAll("label"));
      var chosen = null;
      labels.forEach(function (l) {
        if (l.contains(control)) return;
        chosen = l;
      });
      if (!chosen && labels.length) chosen = labels[labels.length - 1];
      var text = chosen ? chosen.textContent : control.getAttribute("name") || "";
      return text.replace(/wajib/gi, "").replace(/\s+/g, " ").trim();
    }

    function readValue(control) {
      if (!control) return "—";
      if (control.type === "file") {
        if (control.files && control.files.length) {
          return Array.prototype.map
            .call(control.files, function (f) {
              return f.name;
            })
            .join(", ");
        }
        return "—";
      }
      if (control.type === "radio") {
        var checked = form.querySelector(
          'input[type="radio"][name="' + control.getAttribute("name") + '"]:checked'
        );
        if (!checked) return "—";
        var lbl = checked.closest ? checked.closest("label") : null;
        return lbl ? lbl.textContent.trim() : checked.value;
      }
      if (control.tagName === "SELECT") {
        var opt = control.options[control.selectedIndex];
        if (!opt || !control.value) return "—";
        return opt.textContent.trim();
      }
      var v = control.value;
      return v && String(v).trim() ? String(v).trim() : "—";
    }

    function buildSummary() {
      if (!summaryHost) return;
      summaryHost.textContent = "";
      var wrote = false;

      steps.forEach(function (step, i) {
        if (i === lastIndex) return;

        var rows = [];
        Array.prototype.forEach.call(step.querySelectorAll(".field"), function (field) {
          if (field.closest && field.closest(".hide")) return;
          var control = controlOf(field);
          if (!control) return;
          var name = control.getAttribute("name");
          if (!name) return;
          var label = labelOf(field, control) || name;
          rows.push({ label: label, value: readValue(control) });
        });

        if (!rows.length) return;
        wrote = true;

        var group = document.createElement("div");
        group.className = "wiz-summary-group";

        var head = document.createElement("div");
        head.className = "wiz-summary-head";
        var title = document.createElement("h3");
        title.className = "wiz-summary-title";
        title.textContent = stepLabel(i);
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "wiz-summary-edit";
        edit.textContent = "Ubah";
        edit.addEventListener("click", function () {
          goTo(i, true);
        });
        head.appendChild(title);
        head.appendChild(edit);
        group.appendChild(head);

        rows.forEach(function (r) {
          var row = document.createElement("div");
          row.className = "wiz-summary-row";
          var l = document.createElement("span");
          l.className = "wiz-summary-label";
          l.textContent = r.label;
          var v = document.createElement("span");
          v.className = "wiz-summary-value";
          v.textContent = r.value;
          row.appendChild(l);
          row.appendChild(v);
          group.appendChild(row);
        });

        summaryHost.appendChild(group);
      });

      if (!wrote) {
        var empty = document.createElement("p");
        empty.className = "wiz-summary-empty";
        empty.textContent = "Belum ada isian.";
        summaryHost.appendChild(empty);
      }
    }

    /* ---------- mulai ---------- */
    goTo(0, false, true);
  });
})();
