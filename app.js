(function () {
  "use strict";
  var STAFF = document.body.dataset.mode === "staff";
  var API = String(CFG.url).replace(/\/+$/, "") + "/rest/v1";
  var COLS = "id,name,type,total,in_use,genre,players,description,updated_at";
  var TL = { built: "닌텐도 내장", rent: "대여용 칩" };
  var G = [], filter = "all", sortOn = false, guestView = false, pin = "", openId = null, busy = false;
  var imgCache = {}, edit = null, saving = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function avail(g) { return g.total - g.in_use; }
  function byId(id) { for (var i = 0; i < G.length; i++) if (G[i].id === id) return G[i]; return null; }
  function canEdit() { return STAFF && !guestView && !!pin; }

  function call(path, method, body) {
    return fetch(API + path, {
      method: method || "GET",
      headers: { apikey: CFG.key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store"
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) {
          var err = new Error((j && j.message) || ("HTTP " + r.status));
          err.status = r.status;
          throw err;
        }
        return j;
      });
    });
  }

  function setMsg(t) { if (STAFF && $("staffmsg")) $("staffmsg").textContent = t; }
  function defaultMsg() { return guestView ? "손님 화면 미리보기" : "직원 모드 · 버튼을 누르면 바로 반영돼요"; }

  function summary() {
    var t = 0, u = 0, b = 0, last = "";
    G.forEach(function (g) {
      if (g.type === "rent") { t += g.total; u += g.in_use; } else b++;
      if (g.updated_at > last) last = g.updated_at;
    });
    $("nKinds").textContent = G.length;
    $("nTotal").textContent = b;
    $("nAvail").textContent = t - u;
    $("nUse").textContent = u;
    var when = "";
    if (last) {
      try {
        when = new Date(last).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
      } catch (e) {}
    }
    $("upd").textContent = when ? "마지막 업데이트 " + when : "";
  }

  function render() {
    var on = canEdit();
    var rows = G.filter(function (g) {
      if (filter === "avail") return g.type === "rent" && avail(g) > 0;
      if (filter === "use") return g.type === "rent" && g.in_use > 0;
      if (filter !== "all") return g.type === filter;
      return true;
    });
    if (sortOn) rows = rows.slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ko"); });
    if (!rows.length) { $("list").innerHTML = '<div class="empty">해당하는 게임이 없어요.</div>'; return; }
    $("list").innerHTML = rows.map(function (g) {
      var a = avail(g), ok = a > 0;
      var right = g.type === "rent"
        ? '<div class="st ' + (ok ? "ok" : "no") + '"><b>' + a + "/" + g.total + "</b>" + (ok ? "사용 가능" : "사용 중") + "</div>"
        : '<div class="nr">대여 필요없음</div>';
      var acts = on && g.type === "rent"
        ? '<div class="acts"><button class="use" data-use="' + g.id + '"' + (a < 1 || busy ? " disabled" : "") + ' aria-label="대여 (사용 가능 수 줄이기)">−</button>' +
          '<button class="ret" data-ret="' + g.id + '"' + (g.in_use < 1 || busy ? " disabled" : "") + ' aria-label="반납 (사용 가능 수 늘리기)">+</button></div>'
        : "";
      return '<div class="row"><button class="game" data-id="' + g.id + '"><div class="t"><strong>' + esc(g.name) +
        '</strong><span class="tag ' + g.type + '">' + TL[g.type] + "</span></div>" + right + "</button>" + acts + "</div>";
    }).join("");
  }

  /* ---------- 상세 화면 ---------- */
  function imgInner(id) {
    var src = null;
    if (edit && edit.image !== undefined) src = edit.image;
    else if (imgCache.hasOwnProperty(id)) src = imgCache[id];
    else return '<span>불러오는 중…</span>';
    return src ? '<img alt="" src="' + esc(src) + '">' : "<span>이미지<br>없음</span>";
  }
  function updateImageBox() {
    if (openId === null || !$("imgbox")) return;
    $("imgbox").innerHTML = imgInner(openId);
  }
  function loadImage(id) {
    if (imgCache.hasOwnProperty(id)) return;
    call("/games?id=eq." + id + "&select=image").then(function (rows) {
      imgCache[id] = rows && rows[0] ? (rows[0].image || "") : "";
      if (openId === id) updateImageBox();
    }).catch(function () {
      imgCache[id] = "";
      if (openId === id) updateImageBox();
    });
  }

  function renderSheet() {
    var g = byId(openId);
    if (!g) return;
    var on = !!edit;
    var v = on ? edit : g;
    var statusHtml = (on ? edit.type : g.type) === "rent"
      ? '<div class="status"><span>사용 가능 <b>' + avail(g) + "/" + g.total + "</b></span><span>사용 중 <b>" + g.in_use + "</b></span></div>"
      : '<div class="status gray">대여 필요없음</div>';

    var left = '<div class="imgcol"><div class="imgbox" id="imgbox">' + imgInner(g.id) + "</div>" +
      (on ? '<div class="imgbtns"><button type="button" id="pickImg">사진 선택</button><button type="button" id="delImg">삭제</button></div>' +
            '<input type="file" id="fileIn" accept="image/*" hidden>' : "") + "</div>";

    var ttl, genre, players, desc;
    if (on) {
      ttl = '<div class="box ttl"><small>이름</small><input id="fName" value="' + esc(v.name) + '" maxlength="60" aria-label="게임 이름"></div>';
      genre = '<div class="box"><small>장르</small><input id="fGenre" value="' + esc(v.genre) + '" maxlength="30" aria-label="장르"></div>';
      players = '<div class="box"><small>가능 인원수</small><input id="fPlayers" value="' + esc(v.players) + '" maxlength="20" aria-label="가능 인원수"></div>';
      desc = '<div class="box desc"><small>설명</small><textarea id="fDesc" aria-label="게임 설명" maxlength="1000">' + esc(v.description) + "</textarea></div>";
    } else {
      ttl = '<div class="box ttl"><small>이름</small><div class="v" id="sTitle">' + esc(v.name) + "</div></div>";
      genre = '<div class="box"><small>장르</small><div class="v">' + esc(v.genre || "-") + "</div></div>";
      players = '<div class="box"><small>가능 인원수</small><div class="v">' + esc(v.players || "-") + "</div></div>";
      desc = '<div class="box desc"><small>설명</small><div class="v">' + esc(v.description) + "</div></div>";
    }

    var tag = '<span class="tag ' + v.type + '">' + TL[v.type] + "</span>";
    var staffPanel = "";
    if (on) {
      staffPanel = '<div class="ed"><h3>직원 설정</h3><div class="seg">' +
        ["built", "rent"].map(function (k) { return '<button type="button" data-type="' + k + '" aria-pressed="' + (edit.type === k) + '">' + TL[k] + "</button>"; }).join("") +
        "</div>" +
        (edit.type === "rent"
          ? '<div class="cnt"><button type="button" data-tot="-1" aria-label="보유 개수 줄이기">−</button><span>보유 ' + edit.total + '개</span><button type="button" data-tot="1" aria-label="보유 개수 늘리기">+</button></div>'
          : "") +
        '<div class="err" id="saveErr" role="alert"></div></div>' +
        '<button type="button" class="save" id="saveBtn">저장</button>';
    }
    $("sheet").innerHTML = '<div class="dt">' + left + '<div class="right">' + ttl + '<div class="meta">' + genre + players + "</div>" + desc + "</div></div>" +
      '<div class="tagrow">' + tag + "</div>" + statusHtml + staffPanel +
      '<button type="button" class="close" id="close">' + (on ? "취소" : "닫기") + "</button>";
    $("bg").setAttribute("aria-label", g.name);
  }

  function openSheet(id) {
    var g = byId(id);
    if (!g) return;
    openId = id;
    edit = canEdit()
      ? { name: g.name, type: g.type, total: g.total, genre: g.genre, players: g.players, description: g.description, image: undefined }
      : null;
    renderSheet();
    $("bg").classList.add("on");
    loadImage(id);
  }
  function closeSheet() { openId = null; edit = null; $("bg").classList.remove("on"); }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = reject;
      fr.onload = function () {
        var im = new Image();
        im.onerror = reject;
        im.onload = function () {
          var max = 640, s = Math.min(1, max / Math.max(im.width, im.height));
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(im.width * s));
          c.height = Math.max(1, Math.round(im.height * s));
          var x = c.getContext("2d");
          x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
          x.drawImage(im, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", 0.82));
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function saveEdit() {
    if (!edit || saving) return;
    var g = byId(openId);
    var name = edit.name.trim();
    if (!name) { $("saveErr").textContent = "이름을 입력해 주세요."; return; }
    if (edit.type === "rent" && edit.total < g.in_use) { $("saveErr").textContent = "보유 개수가 사용 중인 개수보다 적을 수 없어요."; return; }
    saving = true;
    $("saveBtn").disabled = true;
    setMsg("저장 중…");
    var body = {
      p_pin: pin, p_id: g.id, p_name: name, p_type: edit.type, p_total: edit.total,
      p_genre: edit.genre.trim(), p_players: edit.players.trim(), p_description: edit.description
    };
    if (edit.image !== undefined) body.p_image = edit.image;
    var id = g.id, newImg = edit.image;
    call("/rpc/staff_update_game", "POST", body).then(function () {
      if (newImg !== undefined) imgCache[id] = newImg;
      saving = false;
      closeSheet();
      return load();
    }).then(function () { setMsg("저장했어요"); setTimeout(function () { if (!busy && !saving) setMsg(defaultMsg()); }, 2500); })
      .catch(function (e) {
        saving = false;
        if ($("saveBtn")) $("saveBtn").disabled = false;
        onStaffError(e);
      });
  }

  function load() {
    return call("/games?select=" + COLS + "&order=id.asc").then(function (rows) {
      G = rows || [];
      summary();
      render();
      if (STAFF && !saving) setMsg(defaultMsg());
    }).catch(function () {
      if (STAFF) setMsg("불러오지 못했어요. 새로고침을 눌러 주세요");
      else $("upd").textContent = "현황을 불러오지 못했어요. 새로고침을 눌러 주세요";
    });
  }

  function onStaffError(e) {
    if (e && e.message === "bad pin") {
      pin = "";
      try { localStorage.removeItem("staffPin"); } catch (x) {}
      closeSheet();
      showGate("PIN이 바뀌었어요. 다시 입력해 주세요.");
    } else {
      setMsg("저장하지 못했어요. 다시 눌러 주세요");
      if ($("saveErr")) $("saveErr").textContent = "저장하지 못했어요. 이미지가 너무 크거나 연결이 불안정할 수 있어요.";
    }
  }

  function adjust(id, delta) {
    if (busy) return;
    busy = true; render();
    setMsg("저장 중…");
    call("/rpc/staff_adjust_in_use", "POST", { p_pin: pin, p_id: id, p_delta: delta })
      .then(function () { busy = false; return load(); })
      .catch(function (e) { busy = false; render(); onStaffError(e); });
  }

  function showGate(msg) {
    $("gate").classList.add("on");
    $("pinerr").textContent = msg || "";
    $("pininput").value = "";
    $("pininput").focus();
  }
  function enterStaff(p) {
    pin = p;
    $("gate").classList.remove("on");
    render();
    setMsg(defaultMsg());
  }

  function bind() {
    $("list").addEventListener("click", function (e) {
      var u = e.target.closest("[data-use]"), r = e.target.closest("[data-ret]"), b = e.target.closest(".game");
      if (u) adjust(+u.dataset.use, 1);
      else if (r) adjust(+r.dataset.ret, -1);
      else if (b) openSheet(+b.dataset.id);
    });

    $("sheet").addEventListener("click", function (e) {
      if (e.target.closest("#close")) { closeSheet(); return; }
      if (!edit) return;
      var t = e.target.closest("[data-type]"), n = e.target.closest("[data-tot]");
      if (t) { edit.type = t.dataset.type; renderSheet(); }
      else if (n) {
        var v = edit.total + (+n.dataset.tot);
        if (v >= 1 && v <= 99) { edit.total = v; renderSheet(); }
      }
      else if (e.target.closest("#pickImg")) $("fileIn").click();
      else if (e.target.closest("#delImg")) { edit.image = ""; updateImageBox(); }
      else if (e.target.closest("#saveBtn")) saveEdit();
    });
    $("sheet").addEventListener("input", function (e) {
      if (!edit) return;
      var id = e.target.id;
      if (id === "fName") edit.name = e.target.value;
      else if (id === "fGenre") edit.genre = e.target.value;
      else if (id === "fPlayers") edit.players = e.target.value;
      else if (id === "fDesc") edit.description = e.target.value;
    });
    $("sheet").addEventListener("change", function (e) {
      if (!edit || e.target.id !== "fileIn") return;
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type)) { $("saveErr").textContent = "이미지 파일만 올릴 수 있어요."; return; }
      fileToDataUrl(f).then(function (url) {
        if (!edit) return;
        edit.image = url;
        updateImageBox();
        if ($("saveErr")) $("saveErr").textContent = "";
      }).catch(function () { if ($("saveErr")) $("saveErr").textContent = "이미지를 읽지 못했어요. 다른 사진으로 해 보세요."; });
      e.target.value = "";
    });

    $("bg").addEventListener("click", function (e) { if (e.target === $("bg")) closeSheet(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });
    $("tabs").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      filter = b.dataset.f;
      Array.prototype.forEach.call($("tabs").children, function (x) { x.setAttribute("aria-pressed", x === b); });
      render();
    });
    $("sortbtn").onclick = function () { sortOn = !sortOn; this.setAttribute("aria-pressed", sortOn); render(); };
    $("refresh").onclick = function () { imgCache = {}; load(); };
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !$("bg").classList.contains("on")) load(); });
    setInterval(function () { if (!document.hidden && !$("bg").classList.contains("on") && !busy && !saving) load(); }, 30000);

    if (STAFF) {
      $("viewbtn").onclick = function () {
        guestView = !guestView;
        $("viewbtn").textContent = guestView ? "직원 모드로 돌아가기" : "손님 화면 보기";
        closeSheet(); render(); setMsg(defaultMsg());
      };
      $("pinform").addEventListener("submit", function (e) {
        e.preventDefault();
        var p = $("pininput").value.trim();
        if (!p) return;
        $("pinerr").textContent = "확인 중…";
        call("/rpc/staff_check", "POST", { p_pin: p }).then(function (ok) {
          if (ok === true) {
            try { localStorage.setItem("staffPin", p); } catch (x) {}
            enterStaff(p);
          } else {
            showGate("PIN이 맞지 않아요.");
          }
        }).catch(function () { $("pinerr").textContent = "확인하지 못했어요. 잠시 뒤 다시 해 주세요."; });
      });
    }
  }

  bind();
  load();

  if (STAFF) {
    var saved = "";
    try { saved = localStorage.getItem("staffPin") || ""; } catch (e) {}
    if (!saved) showGate("");
    else {
      call("/rpc/staff_check", "POST", { p_pin: saved }).then(function (ok) {
        if (ok === true) enterStaff(saved); else showGate("PIN을 다시 입력해 주세요.");
      }).catch(function () { showGate(""); });
    }
  }
})();
(function () {
  "use strict";
  var STAFF = document.body.dataset.mode === "staff";
  var API = String(CFG.url).replace(/\/+$/, "") + "/rest/v1";
  var TL = { built: "닌텐도 내장", rent: "대여용 칩" };
  var G = [], filter = "all", sortOn = false, guestView = false, pin = "", openId = null, busy = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function avail(g) { return g.total - g.in_use; }
  function byId(id) { for (var i = 0; i < G.length; i++) if (G[i].id === id) return G[i]; return null; }
  function canEdit() { return STAFF && !guestView && !!pin; }

  function call(path, method, body) {
    return fetch(API + path, {
      method: method || "GET",
      headers: { apikey: CFG.key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store"
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) {
          var err = new Error((j && j.message) || ("HTTP " + r.status));
          err.status = r.status;
          throw err;
        }
        return j;
      });
    });
  }

  function setMsg(t) { if (STAFF && $("staffmsg")) $("staffmsg").textContent = t; }
  function defaultMsg() { return guestView ? "손님 화면 미리보기" : "직원 모드 · 버튼을 누르면 바로 반영돼요"; }

  function summary() {
    var t = 0, u = 0, b = 0, last = "";
    G.forEach(function (g) {
      if (g.type === "rent") { t += g.total; u += g.in_use; } else b++;
      if (g.updated_at > last) last = g.updated_at;
    });
    $("nKinds").textContent = G.length;
    $("nTotal").textContent = b;
    $("nAvail").textContent = t - u;
    $("nUse").textContent = u;
    var when = "";
    if (last) {
      try {
        when = new Date(last).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
      } catch (e) {}
    }
    $("upd").textContent = when ? "마지막 업데이트 " + when : "";
  }

  function render() {
    var on = canEdit();
    var rows = G.filter(function (g) {
      if (filter === "avail") return g.type === "rent" && avail(g) > 0;
      if (filter === "use") return g.type === "rent" && g.in_use > 0;
      if (filter !== "all") return g.type === filter;
      return true;
    });
    if (sortOn) rows = rows.slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ko"); });
    if (!rows.length) { $("list").innerHTML = '<div class="empty">해당하는 게임이 없어요.</div>'; return; }
    $("list").innerHTML = rows.map(function (g) {
      var a = avail(g), ok = a > 0;
      var right = g.type === "rent"
        ? '<div class="st ' + (ok ? "ok" : "no") + '"><b>' + a + "/" + g.total + "</b>" + (ok ? "사용 가능" : "사용 중") + "</div>"
        : '<div class="nr">대여 필요없음</div>';
      var acts = on && g.type === "rent"
        ? '<div class="acts"><button class="use" data-use="' + g.id + '"' + (a < 1 || busy ? " disabled" : "") + ' aria-label="대여 (사용 가능 수 줄이기)">−</button>' +
          '<button class="ret" data-ret="' + g.id + '"' + (g.in_use < 1 || busy ? " disabled" : "") + ' aria-label="반납 (사용 가능 수 늘리기)">+</button></div>'
        : "";
      return '<div class="row"><button class="game" data-id="' + g.id + '"><div class="t"><strong>' + esc(g.name) +
        '</strong><span class="tag ' + g.type + '">' + TL[g.type] + "</span></div>" + right + "</button>" + acts + "</div>";
    }).join("");
  }

  function openSheet(id) {
    var g = byId(id);
    if (!g) return;
    openId = id;
    var a = avail(g), on = canEdit();
    var meta = "<dt>장르</dt><dd>" + esc(g.genre || "-") + "</dd>" +
      (g.players ? "<dt>인원</dt><dd>" + esc(g.players) + "</dd>" : "") +
      (g.type === "rent"
        ? "<dt>보유</dt><dd>" + g.total + "개</dd><dt>사용 가능</dt><dd>" + a + "개</dd><dt>사용 중</dt><dd>" + g.in_use + "개</dd>"
        : "<dt>대여</dt><dd>필요 없음</dd>");
    var ed = on
      ? '<div class="ed"><h3>직원 설정</h3><div class="seg">' +
        ["built", "rent"].map(function (k) { return '<button data-type="' + k + '" aria-pressed="' + (g.type === k) + '">' + TL[k] + "</button>"; }).join("") +
        "</div>" +
        (g.type === "rent"
          ? '<div class="cnt"><button data-tot="-1" aria-label="보유 개수 줄이기">−</button><span>보유 ' + g.total + '개</span><button data-tot="1" aria-label="보유 개수 늘리기">+</button></div>'
          : "") +
        '<textarea id="descEd" aria-label="게임 설명">' + esc(g.description) + "</textarea></div>"
      : "";
    $("sheet").innerHTML = '<h2 id="sTitle">' + esc(g.name) + '</h2><span class="tag ' + g.type + '">' + TL[g.type] + "</span>" +
      "<p>" + esc(g.description) + '</p><dl class="kv">' + meta + "</dl>" + ed + '<button class="close" id="close">닫기</button>';
    $("bg").classList.add("on");
    $("close").onclick = closeSheet;
    if (on) {
      $("descEd").onchange = function () { saveGame(g.id, g.type, g.total, this.value); };
    }
  }
  function closeSheet() { openId = null; $("bg").classList.remove("on"); }

  function load() {
    return call("/games?select=*&order=id.asc").then(function (rows) {
      G = rows || [];
      summary();
      render();
      if (openId !== null && !$("bg").classList.contains("on")) openId = null;
      if (STAFF) setMsg(defaultMsg());
    }).catch(function () {
      if (STAFF) setMsg("불러오지 못했어요. 새로고침을 눌러 주세요");
      else $("upd").textContent = "현황을 불러오지 못했어요. 새로고침을 눌러 주세요";
    });
  }

  function onStaffError(e) {
    if (e && e.message === "bad pin") {
      pin = "";
      try { localStorage.removeItem("staffPin"); } catch (x) {}
      showGate("PIN이 바뀌었어요. 다시 입력해 주세요.");
    } else {
      setMsg("저장하지 못했어요. 다시 눌러 주세요");
    }
  }

  function adjust(id, delta) {
    if (busy) return;
    busy = true; render();
    setMsg("저장 중…");
    call("/rpc/staff_adjust_in_use", "POST", { p_pin: pin, p_id: id, p_delta: delta })
      .then(function () { busy = false; return load(); })
      .then(function () { if (openId === id) openSheet(id); })
      .catch(function (e) { busy = false; render(); onStaffError(e); });
  }

  function saveGame(id, type, total, desc) {
    setMsg("저장 중…");
    call("/rpc/staff_update_game", "POST", { p_pin: pin, p_id: id, p_type: type, p_total: total, p_description: desc })
      .then(function () { return load(); })
      .then(function () { openSheet(id); })
      .catch(onStaffError);
  }

  function showGate(msg) {
    $("gate").classList.add("on");
    $("pinerr").textContent = msg || "";
    $("pininput").value = "";
    $("pininput").focus();
  }
  function enterStaff(p) {
    pin = p;
    $("gate").classList.remove("on");
    render();
    setMsg(defaultMsg());
  }

  function bind() {
    $("list").addEventListener("click", function (e) {
      var u = e.target.closest("[data-use]"), r = e.target.closest("[data-ret]"), b = e.target.closest(".game");
      if (u) adjust(+u.dataset.use, 1);
      else if (r) adjust(+r.dataset.ret, -1);
      else if (b) openSheet(+b.dataset.id);
    });
    $("sheet").addEventListener("click", function (e) {
      var g = byId(openId); if (!g) return;
      var t = e.target.closest("[data-type]"), n = e.target.closest("[data-tot]");
      var desc = $("descEd") ? $("descEd").value : g.description;
      if (t) saveGame(g.id, t.dataset.type, g.total, desc);
      else if (n) {
        var v = g.total + (+n.dataset.tot);
        if (v < 1 || v < g.in_use) return;
        saveGame(g.id, g.type, v, desc);
      }
    });
    $("bg").addEventListener("click", function (e) { if (e.target === $("bg")) closeSheet(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });
    $("tabs").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      filter = b.dataset.f;
      Array.prototype.forEach.call($("tabs").children, function (x) { x.setAttribute("aria-pressed", x === b); });
      render();
    });
    $("sortbtn").onclick = function () { sortOn = !sortOn; this.setAttribute("aria-pressed", sortOn); render(); };
    $("refresh").onclick = function () { load(); };
    document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
    setInterval(function () { if (!document.hidden && !$("bg").classList.contains("on") && !busy) load(); }, 30000);

    if (STAFF) {
      $("viewbtn").onclick = function () {
        guestView = !guestView;
        $("viewbtn").textContent = guestView ? "직원 모드로 돌아가기" : "손님 화면 보기";
        closeSheet(); render(); setMsg(defaultMsg());
      };
      $("pinform").addEventListener("submit", function (e) {
        e.preventDefault();
        var p = $("pininput").value.trim();
        if (!p) return;
        $("pinerr").textContent = "확인 중…";
        call("/rpc/staff_check", "POST", { p_pin: p }).then(function (ok) {
          if (ok === true) {
            try { localStorage.setItem("staffPin", p); } catch (x) {}
            enterStaff(p);
          } else {
            showGate("PIN이 맞지 않아요.");
          }
        }).catch(function () { $("pinerr").textContent = "확인하지 못했어요. 잠시 뒤 다시 해 주세요."; });
      });
    }
  }

  bind();
  load();

  if (STAFF) {
    var saved = "";
    try { saved = localStorage.getItem("staffPin") || ""; } catch (e) {}
    if (!saved) showGate("");
    else {
      call("/rpc/staff_check", "POST", { p_pin: saved }).then(function (ok) {
        if (ok === true) enterStaff(saved); else showGate("PIN을 다시 입력해 주세요.");
      }).catch(function () { showGate(""); });
    }
  }
})();
