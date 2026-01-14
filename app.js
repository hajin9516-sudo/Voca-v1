/* VoCapture v1 - localStorage 기반 단어장 + 오늘 + 퀴즈
   - AI가 뽑아준 JSON을 붙여넣어 단어를 일괄 추가
   - 단어장 여러 개 지원
   - 오늘의 단어장(덱) 지원
   - PoP 퀴즈: 앱 켜진 동안 주기적으로 랜덤 1문제 모달
*/

(() => {
  const $ = (sel, el=document) => el.querySelector(sel);
  const $$ = (sel, el=document) => Array.from(el.querySelectorAll(sel));

  // ---------- Storage ----------
  const KEY = "vocapture_v1";
  const nowISO = () => new Date().toISOString();
  const uid = () => Math.random().toString(36).slice(2,10) + Math.random().toString(36).slice(2,6);

  const defaultState = () => ({
    version: 1,
    books: [
      // {id, name, createdAt, words:[{id,en,ko,note,addedAt,level,wrong,right,lastSeen}]}
    ],
    today: {
      ids: [], // word ids (global unique)
      day: new Date().toISOString().slice(0,10),
    },
    pop: { enabled:false, intervalMin: 15 },
    stats: { right:0, wrong:0 }
  });

  function load(){
    try{
      const raw = localStorage.getItem(KEY);
      if(!raw) return defaultState();
      const s = JSON.parse(raw);
      return migrate(s);
    }catch(e){
      return defaultState();
    }
  }
  function save(){
    localStorage.setItem(KEY, JSON.stringify(state));
    renderBadges();
  }
  function migrate(s){
    if(!s || typeof s !== "object") return defaultState();
    if(!s.version) s.version = 1;
    if(!Array.isArray(s.books)) s.books = [];
    if(!s.today) s.today = { ids:[], day: new Date().toISOString().slice(0,10) };
    if(!s.pop) s.pop = { enabled:false, intervalMin: 15 };
    if(!s.stats) s.stats = { right:0, wrong:0 };

    // 날짜 바뀌면 today 초기화(원하면 나중에 옵션으로 바꾸면 됨)
    const todayStr = new Date().toISOString().slice(0,10);
    if(s.today.day !== todayStr){
      s.today.day = todayStr;
      s.today.ids = [];
    }

    // ensure word fields
    for(const b of s.books){
      b.words ||= [];
      for(const w of b.words){
        w.id ||= uid();
        w.note ||= "";
        w.addedAt ||= nowISO();
        w.level ||= 0;
        w.right ||= 0;
        w.wrong ||= 0;
        w.lastSeen ||= null;
      }
    }
    return s;
  }

  let state = load();

  // ---------- Schema example ----------
  const schemaExample = {
    meta: { title: "예: 2026-01-13 학교 단어장", source: "paper photo", note: "optional" },
    words: [
      { en: "accurate", ko: "정확한", note: "optional" },
      { en: "achieve", ko: "달성하다" }
    ]
  };
  $("#schemaExample").textContent = JSON.stringify(schemaExample, null, 2);

  // ---------- Navigation ----------
  const views = $$(".view");
  const tabs = $$(".tab");

  function go(viewName){
    views.forEach(v => v.classList.toggle("active", v.dataset.view === viewName));
    tabs.forEach(t => t.classList.toggle("active", t.dataset.go === viewName));
    // update subtitle
    const subMap = {
      home: "오늘 · PoP 퀴즈 · 빠른 시작",
      import: "사진 → AI 코드 → 표 → 단어장에 추가",
      books: "단어장 관리 · 검색 · 오늘에 넣기",
      today: "오늘의 단어장 · 플래시카드 · 퀴즈",
      quiz: "여러 단어장 섞어서 퀴즈",
      settings: "백업 · 가져오기 · 초기화"
    };
    $("#appSub").textContent = subMap[viewName] || "단어장";
    location.hash = viewName;
    if(viewName === "books") renderBooks();
    if(viewName === "today") renderToday();
    if(viewName === "import") renderImportPickers();
    if(viewName === "quiz") renderQuizPickers();
    if(viewName === "home") renderHome();
  }

  $("#nav").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if(!btn) return;
    go(btn.dataset.go);
  });

  $$("[data-nav]").forEach(b => b.addEventListener("click", () => go(b.dataset.nav)));

  window.addEventListener("hashchange", () => {
    const v = (location.hash || "#home").slice(1);
    const ok = ["home","import","books","today","quiz","settings"].includes(v);
    go(ok ? v : "home");
  });

  // ---------- Helpers ----------
  function getAllWords(){
    const arr = [];
    for(const b of state.books){
      for(const w of b.words){
        arr.push({ ...w, bookId: b.id, bookName: b.name });
      }
    }
    return arr;
  }
  function findWordById(wordId){
    for(const b of state.books){
      const w = b.words.find(x => x.id === wordId);
      if(w) return { book: b, word: w };
    }
    return null;
  }
  function normalizeText(s){
    return (s || "").toString().trim();
  }
  function keyOfWord(en, ko){
    return (normalizeText(en).toLowerCase() + "||" + normalizeText(ko)).trim();
  }

  // ---------- Home ----------
  function renderHome(){
    $("#todayCount").textContent = state.today.ids.length;
    $("#togglePop").checked = !!state.pop.enabled;
    $("#popInterval").value = state.pop.intervalMin || 15;
  }

  $("#btnStartToday").addEventListener("click", () => {
    if(state.today.ids.length === 0){
      toast("오늘 단어장이 비어있어. 단어장에서 체크해서 넣어줘!");
      go("books");
      return;
    }
    openStudyModal(state.today.ids, "today");
  });

  $("#btnPopNow").addEventListener("click", () => {
    popOneQuiz();
  });

  $("#togglePop").addEventListener("change", (e) => {
    state.pop.enabled = e.target.checked;
    save();
    syncPopTimer();
    toast(state.pop.enabled ? "PoP 자동 켰어 (앱 켜진 동안만)" : "PoP 자동 껐어");
  });

  $("#popInterval").addEventListener("change", (e) => {
    const v = clamp(parseInt(e.target.value || "15", 10), 1, 120);
    state.pop.intervalMin = v;
    e.target.value = v;
    save();
    syncPopTimer();
  });

  // ---------- Import / Preview ----------
  let previewWords = []; // {en,ko,note}
  let selectedBookIds = new Set();

  function renderImportPickers(){
    // reset selection
    selectedBookIds = new Set(state.books.map(b => b.id).slice(0,1)); // default: first book if exists
    paintBookPicker($("#bookPicker"), selectedBookIds);
  }

  function paintBookPicker(container, setRef){
    container.innerHTML = "";
    if(state.books.length === 0){
      container.innerHTML = "<div class='muted small'>단어장이 아직 없어. 아래에서 새로 만들어줘.</div>";
      return;
    }
    for(const b of state.books){
      const pill = document.createElement("div");
      pill.className = "pill" + (setRef.has(b.id) ? " on" : "");
      pill.textContent = b.name;
      pill.title = "클릭해서 선택/해제";
      pill.addEventListener("click", () => {
        if(setRef.has(b.id)) setRef.delete(b.id);
        else setRef.add(b.id);
        paintBookPicker(container, setRef);
      });
      container.appendChild(pill);
    }
  }

  $("#btnNewBook").addEventListener("click", async () => {
    const name = await promptModal("새 단어장 이름", "예: 수능 어휘 1");
    if(!name) return;
    createBook(name);
    renderImportPickers();
    renderBooks();
    toast("단어장 만들었어!");
  });

  $("#btnPreview").addEventListener("click", () => {
    const raw = $("#importText").value.trim();
    if(!raw){
      toast("JSON 코드를 붙여넣어줘!");
      return;
    }
    let obj;
    try{
      obj = JSON.parse(raw);
    }catch(e){
      toast("JSON 파싱 실패… 괄호/쉼표 한 번만 확인해줘!");
      return;
    }
    const words = parseImport(obj);
    if(words.length === 0){
      toast("추출된 단어가 없어. words 배열 형식인지 확인해줘!");
      return;
    }
    previewWords = words;
    showPreview(words);
  });

  $("#btnClearImport").addEventListener("click", () => {
    $("#importText").value = "";
    $("#previewCard").style.display = "none";
    previewWords = [];
    toast("비웠어");
  });

  function parseImport(obj){
    // Accept both {words:[...]} or {data:{words:[...]}} for flexibility
    let arr = [];
    if(Array.isArray(obj?.words)) arr = obj.words;
    else if(Array.isArray(obj?.data?.words)) arr = obj.data.words;
    else if(Array.isArray(obj)) arr = obj;

    const cleaned = [];
    for(const it of arr){
      const en = normalizeText(it?.en ?? it?.english ?? it?.word ?? "");
      const ko = normalizeText(it?.ko ?? it?.korean ?? it?.meaning ?? it?.kr ?? "");
      const note = normalizeText(it?.note ?? it?.memo ?? it?.example ?? "");
      if(!en || !ko) continue;
      cleaned.push({ en, ko, note });
    }
    return cleaned;
  }

  function showPreview(words){
    $("#previewCard").style.display = "block";
    paintBookPicker($("#bookPicker"), selectedBookIds);
    const tbody = $("#previewTable tbody");
    tbody.innerHTML = "";
    for(const w of words.slice(0,500)){
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${escapeHtml(w.en)}</td><td>${escapeHtml(w.ko)}</td><td>${escapeHtml(w.note||"")}</td>`;
      tbody.appendChild(tr);
    }
    if(words.length > 500){
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="3" class="muted small">미리보기는 500개까지만 보여줘 (추가는 전체 다 됨)</td>`;
      tbody.appendChild(tr);
    }

    // duplicate info estimate
    const existingKeys = new Set(getAllWords().map(w => keyOfWord(w.en, w.ko)));
    const dup = words.filter(w => existingKeys.has(keyOfWord(w.en, w.ko))).length;
    $("#dupInfo").textContent = dup ? `중복 예상: ${dup}개 (중복은 자동으로 건너뛸게)` : "중복 예상 없음";
  }

  $("#btnAddWords").addEventListener("click", async () => {
    if(previewWords.length === 0){
      toast("먼저 미리보기를 해줘!");
      return;
    }
    if(state.books.length === 0){
      const name = await promptModal("단어장 이름이 필요해", "예: 학교 단어장");
      if(!name) return;
      createBook(name);
    }
    if(selectedBookIds.size === 0){
      toast("추가할 단어장을 최소 1개 선택해줘!");
      return;
    }
    const addToToday = $("#addToToday").checked;

    let added = 0, skipped = 0, todayAdded = 0;
    const allKeys = new Map(); // bookId -> set(keys)
    for(const b of state.books){
      allKeys.set(b.id, new Set(b.words.map(w => keyOfWord(w.en, w.ko))));
    }

    const newGlobalIds = []; // for today

    for(const bookId of selectedBookIds){
      const book = state.books.find(b => b.id === bookId);
      if(!book) continue;
      const keys = allKeys.get(bookId);

      for(const pw of previewWords){
        const k = keyOfWord(pw.en, pw.ko);
        if(keys.has(k)){
          skipped++;
          continue;
        }
        const w = {
          id: uid(),
          en: pw.en,
          ko: pw.ko,
          note: pw.note || "",
          addedAt: nowISO(),
          level: 0,
          right: 0,
          wrong: 0,
          lastSeen: null
        };
        book.words.unshift(w);
        keys.add(k);
        added++;
        newGlobalIds.push(w.id);
      }
    }

    if(addToToday){
      for(const wid of newGlobalIds){
        if(!state.today.ids.includes(wid)){
          state.today.ids.push(wid);
          todayAdded++;
        }
      }
    }

    save();
    showPreview(previewWords);
    toast(`추가 완료! 추가 ${added} · 중복 스킵 ${skipped}${addToToday ? ` · 오늘 ${todayAdded}` : ""}`);
    renderBooks();
    renderHome();
  });

  // ---------- Books ----------
  function createBook(name){
    const b = { id: uid(), name: name.trim(), createdAt: nowISO(), words: [] };
    state.books.unshift(b);
    save();
    return b;
  }

  $("#btnCreateBook").addEventListener("click", async () => {
    const name = await promptModal("단어장 만들기", "예: 수능 2000");
    if(!name) return;
    createBook(name);
    renderBooks();
    toast("만들었어!");
  });

  $("#searchBooks").addEventListener("input", () => renderBooks());

  function renderBooks(){
    const q = normalizeText($("#searchBooks").value).toLowerCase();
    const list = $("#booksList");
    list.innerHTML = "";

    if(state.books.length === 0){
      list.innerHTML = `<div class="muted">단어장이 없어. 위에서 “＋ 단어장 만들기” 눌러줘.</div>`;
      return;
    }

    for(const b of state.books){
      const count = b.words.length;
      const filtered = q ? b.words.filter(w => (w.en+w.ko+w.note).toLowerCase().includes(q)) : b.words;
      const showCount = q ? filtered.length : count;

      const item = document.createElement("div");
      item.className = "item";
      item.innerHTML = `
        <div class="item__main">
          <div class="item__title">${escapeHtml(b.name)}</div>
          <div class="item__sub">${showCount}개${q ? ` (전체 ${count}개 중 검색)` : ""}</div>
        </div>
        <div class="item__actions">
          <button class="btn small" data-act="open">보기</button>
          <button class="btn small" data-act="study">플래시카드</button>
          <button class="btn small" data-act="addtoday">오늘에 넣기</button>
          <button class="btn small danger" data-act="del">삭제</button>
        </div>
      `;

      item.addEventListener("click", async (e) => {
        const act = e.target?.dataset?.act;
        if(!act) return;

        if(act === "open") openBookView(b.id);
        if(act === "study") openStudyModal(b.words.map(w=>w.id), b.id);
        if(act === "addtoday"){
          const added = addAllToToday(b.words.map(w=>w.id));
          toast(`오늘에 ${added}개 넣었어`);
          renderHome();
        }
        if(act === "del"){
          const ok = confirm(`진짜 삭제할까?\n단어장: ${b.name}\n(복구 불가)`);
          if(!ok) return;
          // remove its words from today too
          const ids = new Set(b.words.map(w=>w.id));
          state.today.ids = state.today.ids.filter(id => !ids.has(id));
          state.books = state.books.filter(x => x.id !== b.id);
          save();
          renderBooks();
          renderHome();
          toast("삭제했어");
        }
      });

      list.appendChild(item);
    }
  }

  function openBookView(bookId){
    const b = state.books.find(x => x.id === bookId);
    if(!b) return;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="row wrap" style="margin-bottom:10px">
        <input id="bvSearch" class="grow" placeholder="이 단어장 안에서 검색" />
        <button class="btn" id="bvAddSome">선택해서 오늘에 넣기</button>
      </div>
      <div class="muted small" id="bvInfo"></div>
      <div id="bvList" class="list" style="margin-top:10px"></div>
    `;

    const chosen = new Set();

    function paint(){
      const q = normalizeText($("#bvSearch", wrap).value).toLowerCase();
      const arr = q ? b.words.filter(w => (w.en+w.ko+w.note).toLowerCase().includes(q)) : b.words;
      $("#bvInfo", wrap).textContent = `총 ${b.words.length}개 · 표시 ${arr.length}개 · 선택 ${chosen.size}개`;

      const list = $("#bvList", wrap);
      list.innerHTML = "";
      if(arr.length === 0){
        list.innerHTML = `<div class="muted">표시할 단어가 없어.</div>`;
        return;
      }

      for(const w of arr.slice(0,400)){
        const it = document.createElement("div");
        it.className = "item";
        const inToday = state.today.ids.includes(w.id);
        const isOn = chosen.has(w.id);
        it.innerHTML = `
          <div class="item__main">
            <div class="item__title">${escapeHtml(w.en)} <span class="muted">→</span> ${escapeHtml(w.ko)}</div>
            <div class="item__sub">${escapeHtml(w.note||"")} ${inToday ? " · ✅ 오늘" : ""}</div>
          </div>
          <div class="item__actions">
            <button class="btn small ${isOn ? "primary" : ""}" data-act="pick">${isOn ? "선택됨" : "선택"}</button>
            <button class="btn small" data-act="toggleToday">${inToday ? "오늘 빼기" : "오늘 넣기"}</button>
            <button class="btn small danger" data-act="del">삭제</button>
          </div>
        `;

        it.addEventListener("click", (e) => {
          const act = e.target?.dataset?.act;
          if(!act) return;

          if(act === "pick"){
            if(chosen.has(w.id)) chosen.delete(w.id);
            else chosen.add(w.id);
            paint();
          }
          if(act === "toggleToday"){
            if(state.today.ids.includes(w.id)){
              state.today.ids = state.today.ids.filter(id => id !== w.id);
            }else{
              state.today.ids.push(w.id);
            }
            save();
            paint();
            renderHome();
          }
          if(act === "del"){
            const ok = confirm(`삭제할까?\n${w.en} = ${w.ko}`);
            if(!ok) return;
            b.words = b.words.filter(x => x.id !== w.id);
            state.today.ids = state.today.ids.filter(id => id !== w.id);
            save();
            paint();
            renderHome();
          }
        });

        list.appendChild(it);
      }

      if(arr.length > 400){
        const more = document.createElement("div");
        more.className = "muted small";
        more.textContent = "목록은 400개까지만 보여줘 (검색해서 좁혀봐)";
        list.appendChild(more);
      }
    }

    $("#bvSearch", wrap).addEventListener("input", paint);
    $("#bvAddSome", wrap).addEventListener("click", () => {
      if(chosen.size === 0){
        toast("먼저 단어를 선택해줘!");
        return;
      }
      const added = addAllToToday(Array.from(chosen));
      chosen.clear();
      save();
      paint();
      renderHome();
      toast(`오늘에 ${added}개 넣었어`);
    });

    openModal(b.name, "단어 탭해서 오늘/삭제/선택 가능", wrap);
    paint();
  }

  function addAllToToday(ids){
    let added = 0;
    for(const id of ids){
      if(!state.today.ids.includes(id)){
        state.today.ids.push(id);
        added++;
      }
    }
    save();
    return added;
  }

  // ---------- Today ----------
  function renderToday(){
    $("#todayHint").textContent = state.today.ids.length ? "단어를 탭해서 오늘에서 빼거나, 삭제할 수 있어." : "오늘의 단어장이 비어있어. 단어장에서 넣어줘!";
    const list = $("#todayList");
    list.innerHTML = "";
    if(state.today.ids.length === 0){
      list.innerHTML = `<div class="muted">비어있어.</div>`;
      return;
    }

    for(const id of state.today.ids.slice().reverse()){
      const found = findWordById(id);
      if(!found) continue;
      const {book, word} = found;
      const it = document.createElement("div");
      it.className = "item";
      it.innerHTML = `
        <div class="item__main">
          <div class="item__title">${escapeHtml(word.en)} <span class="muted">→</span> ${escapeHtml(word.ko)}</div>
          <div class="item__sub">${escapeHtml(word.note||"")} · <span class="muted">${escapeHtml(book.name)}</span></div>
        </div>
        <div class="item__actions">
          <button class="btn small" data-act="remove">오늘 빼기</button>
          <button class="btn small danger" data-act="delete">단어 삭제</button>
        </div>
      `;
      it.addEventListener("click", (e) => {
        const act = e.target?.dataset?.act;
        if(!act) return;
        if(act === "remove"){
          state.today.ids = state.today.ids.filter(x => x !== id);
          save();
          renderToday();
          renderHome();
          toast("뺐어");
        }
        if(act === "delete"){
          const ok = confirm(`단어를 완전히 삭제할까?\n${word.en} = ${word.ko}`);
          if(!ok) return;
          // remove from book
          book.words = book.words.filter(w => w.id !== id);
          // remove from today
          state.today.ids = state.today.ids.filter(x => x !== id);
          save();
          renderToday();
          renderBooks();
          renderHome();
          toast("삭제했어");
        }
      });
      list.appendChild(it);
    }
  }

  $("#btnStudyToday").addEventListener("click", () => {
    if(state.today.ids.length === 0){ toast("오늘 단어장이 비어있어!"); return; }
    openStudyModal(state.today.ids, "today");
  });
  $("#btnQuizToday").addEventListener("click", () => {
    if(state.today.ids.length === 0){ toast("오늘 단어장이 비어있어!"); return; }
    startInlineQuizFromIds(state.today.ids, "mix", Math.min(20, state.today.ids.length));
    go("quiz");
  });
  $("#btnClearToday").addEventListener("click", () => {
    const ok = confirm("오늘의 단어장을 비울까?");
    if(!ok) return;
    state.today.ids = [];
    save();
    renderToday();
    renderHome();
  });

  // ---------- Quiz view ----------
  let quizSelected = new Set();
  let quizSession = null;

  function renderQuizPickers(){
    quizSelected = new Set(state.books.map(b => b.id).slice(0,1));
    paintBookPicker($("#quizBookPicker"), quizSelected);
    $("#quizArea").style.display = "none";
  }

  $("#btnStartQuiz").addEventListener("click", () => {
    if(state.books.length === 0){ toast("단어장이 없어!"); return; }
    if(quizSelected.size === 0){ toast("단어장을 최소 1개 선택해줘!"); return; }
    const count = clamp(parseInt($("#quizCount").value || "20", 10), 5, 100);
    const mode = $("#quizMode").value;
    const ids = [];
    for(const bid of quizSelected){
      const b = state.books.find(x => x.id === bid);
      if(!b) continue;
      for(const w of b.words) ids.push(w.id);
    }
    if(ids.length === 0){ toast("선택한 단어장에 단어가 없어!"); return; }
    startInlineQuizFromIds(ids, mode, Math.min(count, ids.length));
  });

  function startInlineQuizFromIds(ids, mode, count){
    const pool = shuffle(ids.slice()).slice(0, count);
    const qs = pool.map(id => {
      const found = findWordById(id);
      if(!found) return null;
      const {word} = found;
      const pickMode = (mode === "mix") ? (Math.random() < 0.5 ? "en2ko" : "ko2en") : mode;
      const q = pickMode === "en2ko" ? word.en : word.ko;
      const a = pickMode === "en2ko" ? word.ko : word.en;
      return { id, q, a, mode: pickMode };
    }).filter(Boolean);

    quizSession = { i:0, right:0, wrong:0, qs };
    $("#quizArea").style.display = "block";
    $("#quizAnswer").value = "";
    $("#quizFeedback").textContent = "";
    renderQuizQuestion();
  }

  function renderQuizQuestion(){
    const s = quizSession;
    if(!s || s.qs.length === 0) return;
    const cur = s.qs[s.i];
    $("#quizProgress").textContent = `${s.i+1}/${s.qs.length}`;
    $("#quizScore").textContent = `정답 ${s.right} · 오답 ${s.wrong}`;
    $("#quizQ").textContent = cur.q;
    $("#quizAnswer").value = "";
    $("#quizAnswer").focus();
    $("#quizFeedback").textContent = "";
  }

  $("#btnSubmit").addEventListener("click", () => {
    const s = quizSession;
    if(!s) return;
    const cur = s.qs[s.i];
    const user = normalizeText($("#quizAnswer").value);
    if(!user){ toast("답을 입력해줘!"); return; }

    const ok = checkAnswer(user, cur.a, cur.mode);
    if(ok){
      s.right++;
      state.stats.right++;
      markSeen(cur.id, true);
      $("#quizFeedback").innerHTML = `<b>정답!</b> ${escapeHtml(cur.a)}`;
    }else{
      s.wrong++;
      state.stats.wrong++;
      markSeen(cur.id, false);
      $("#quizFeedback").innerHTML = `<b style="color:#fca5a5">오답…</b> 정답: ${escapeHtml(cur.a)}`;
    }
    save();
    $("#quizScore").textContent = `정답 ${s.right} · 오답 ${s.wrong}`;
  });

  $("#btnReveal").addEventListener("click", () => {
    const s = quizSession;
    if(!s) return;
    const cur = s.qs[s.i];
    $("#quizFeedback").innerHTML = `정답: <b>${escapeHtml(cur.a)}</b>`;
  });

  $("#btnNext").addEventListener("click", () => {
    const s = quizSession;
    if(!s) return;
    if(s.i < s.qs.length-1){
      s.i++;
      renderQuizQuestion();
    }else{
      toast(`끝! 정답 ${s.right} · 오답 ${s.wrong}`);
      $("#quizArea").style.display = "none";
      quizSession = null;
    }
  });

  $("#btnEndQuiz").addEventListener("click", () => {
    quizSession = null;
    $("#quizArea").style.display = "none";
  });

  $("#quizAnswer").addEventListener("keydown", (e) => {
    if(e.key === "Enter") $("#btnSubmit").click();
  });

  function checkAnswer(user, answer, mode){
    // 영→한: 공백/괄호/쉼표 조금 느슨하게
    if(mode === "en2ko"){
      const a = normalizeText(answer).replace(/\s+/g,"");
      const u = normalizeText(user).replace(/\s+/g,"");
      if(a === u) return true;
      // allow multiple meanings separated by , / ; ( )
      const parts = answer.split(/[,;/]/).map(x => normalizeText(x)).filter(Boolean);
      return parts.some(p => normalizeText(user) === p);
    }else{
      // 한→영: 대소문자 무시, 공백/하이픈 느슨하게
      const norm = (s) => normalizeText(s).toLowerCase().replace(/[\s\-]+/g,"");
      const a = norm(answer);
      const u = norm(user);
      if(a === u) return true;
      // allow multiple English forms
      const parts = answer.split(/[,;/]/).map(x => x.trim()).filter(Boolean);
      return parts.some(p => norm(p) === u);
    }
  }

  function markSeen(wordId, wasRight){
    const found = findWordById(wordId);
    if(!found) return;
    const w = found.word;
    w.lastSeen = nowISO();
    if(wasRight) w.right++;
    else w.wrong++;
    // simple leveling
    w.level = clamp((w.right - w.wrong), -3, 10);
  }

  // ---------- Study modal (flashcards) ----------
  function openStudyModal(ids, label){
    const uniq = Array.from(new Set(ids)).filter(id => !!findWordById(id));
    if(uniq.length === 0){ toast("단어가 없어!"); return; }

    const order = shuffle(uniq.slice());
    let i = 0;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="flash" id="flash">
        <div class="flash__q" id="flashQ"></div>
        <div class="flash__a" id="flashA"></div>
        <div class="flash__meta" id="flashMeta"></div>
      </div>
      <div class="row wrap" style="margin-top:12px">
        <button class="btn" id="fcToggle">뜻 보기</button>
        <button class="btn primary" id="fcRight">맞음</button>
        <button class="btn danger" id="fcWrong">틀림</button>
        <button class="btn" id="fcNext">다음</button>
      </div>
      <div class="muted small" style="margin-top:10px" id="fcProg"></div>
    `;

    function paint(){
      const id = order[i];
      const found = findWordById(id);
      if(!found) return;
      const {book, word} = found;
      $("#flashQ", wrap).textContent = word.en;
      $("#flashA", wrap).textContent = word.ko + (word.note ? `\n\n메모: ${word.note}` : "");
      $("#flashMeta", wrap).textContent = `단어장: ${book.name} · 레벨: ${word.level} · 정답 ${word.right} · 오답 ${word.wrong}`;
      $("#fcProg", wrap).textContent = `${i+1}/${order.length}`;
      $("#flash", wrap).classList.remove("showA");
      markSeen(id, true); // seen without judging
      save();
    }

    wrap.addEventListener("click", (e) => {
      const id = e.target?.id;
      if(id === "fcToggle"){
        $("#flash", wrap).classList.toggle("showA");
      }
      if(id === "fcRight"){
        markSeen(order[i], true);
        save();
        toast("좋아");
      }
      if(id === "fcWrong"){
        markSeen(order[i], false);
        save();
        toast("오케이");
      }
      if(id === "fcNext"){
        if(i < order.length-1){
          i++;
          paint();
        }else{
          toast("끝!");
          closeModal();
        }
      }
    });

    openModal("플래시카드", label === "today" ? "오늘 단어" : "단어장", wrap);
    paint();
  }

  // ---------- Quick Add (+) ----------
  $("#btnQuickAdd").addEventListener("click", async () => {
    const en = await promptModal("영어 단어", "예: accurate");
    if(!en) return;
    const ko = await promptModal("뜻(한글)", "예: 정확한");
    if(!ko) return;
    const note = await promptModal("메모(선택)", "예: 발음/예문/헷갈림 포인트");
    if(state.books.length === 0){
      const name = await promptModal("단어장이 없어! 새로 만들자", "예: 임시 단어장");
      if(!name) return;
      createBook(name);
    }
    const book = state.books[0];
    const k = keyOfWord(en, ko);
    const keys = new Set(book.words.map(w => keyOfWord(w.en, w.ko)));
    if(keys.has(k)){
      toast("이미 비슷한 단어가 있어. (중복 방지)");
      return;
    }
    book.words.unshift({ id: uid(), en: en.trim(), ko: ko.trim(), note: (note||"").trim(), addedAt: nowISO(), level:0, right:0, wrong:0, lastSeen:null });
    save();
    renderBooks();
    toast("추가했어!");
  });

  // ---------- Settings: Export / Import / Reset ----------
  $("#btnExport").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type:"application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vocapture_backup_${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("내보냈어");
  });

  $("#fileImport").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if(!file) return;
    try{
      const text = await file.text();
      const obj = JSON.parse(text);
      const merged = migrate(obj);
      state = merged;
      save();
      renderAll();
      toast("가져왔어!");
    }catch(err){
      toast("가져오기 실패… 파일이 JSON인지 확인해줘");
    }finally{
      e.target.value = "";
    }
  });

  $("#btnReset").addEventListener("click", () => {
    const ok = confirm("전체 초기화할까? (복구 불가)");
    if(!ok) return;
    state = defaultState();
    save();
    renderAll();
    toast("초기화 완료");
  });

  // ---------- Modal ----------
  const modal = $("#modal");
  const modalTitle = $("#modalTitle");
  const modalSub = $("#modalSub");
  const modalBody = $("#modalBody");

  function openModal(title, sub, contentEl){
    modalTitle.textContent = title;
    modalSub.textContent = sub || "";
    modalBody.innerHTML = "";
    modalBody.appendChild(contentEl);
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
  }
  function closeModal(){
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
    modalBody.innerHTML = "";
  }
  $("#btnCloseModal").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if(e.target === modal) closeModal();
  });

  // Prompt modal (simple)
  function promptModal(title, placeholder){
    return new Promise((resolve) => {
      const wrap = document.createElement("div");
      wrap.innerHTML = `
        <div class="field">
          <span class="field__label">${escapeHtml(title)}</span>
          <input id="pmInput" placeholder="${escapeHtml(placeholder||"")}" />
        </div>
        <div class="row wrap" style="margin-top:12px">
          <button class="btn" id="pmCancel">취소</button>
          <button class="btn primary" id="pmOk">확인</button>
        </div>
      `;
      openModal("입력", "", wrap);
      const inp = $("#pmInput", wrap);
      inp.focus();

      function done(val){
        closeModal();
        resolve(val);
      }
      wrap.addEventListener("click", (e) => {
        if(e.target.id === "pmCancel") done(null);
        if(e.target.id === "pmOk") done(normalizeText(inp.value) || null);
      });
      inp.addEventListener("keydown", (e) => {
        if(e.key === "Enter") done(normalizeText(inp.value) || null);
      });
    });
  }

  // ---------- Toast ----------
  let toastTimer = null;
  function toast(msg){
    let el = $("#toast");
    if(!el){
      el = document.createElement("div");
      el.id = "toast";
      el.style.position = "fixed";
      el.style.left = "50%";
      el.style.bottom = "86px";
      el.style.transform = "translateX(-50%)";
      el.style.background = "rgba(0,0,0,.55)";
      el.style.border = "1px solid rgba(255,255,255,.12)";
      el.style.color = "white";
      el.style.padding = "10px 12px";
      el.style.borderRadius = "14px";
      el.style.backdropFilter = "blur(8px)";
      el.style.zIndex = "999";
      el.style.fontWeight = "800";
      el.style.maxWidth = "92vw";
      el.style.textAlign = "center";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = "1";
    if(toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.opacity = "0"; }, 1400);
  }

  // ---------- PoP timer ----------
  let popTimer = null;
  function syncPopTimer(){
    if(popTimer){ clearInterval(popTimer); popTimer = null; }
    if(!state.pop.enabled) return;
    popTimer = setInterval(() => {
      // if modal open already, skip
      if(modal.classList.contains("show")) return;
      popOneQuiz(true);
    }, (state.pop.intervalMin || 15) * 60 * 1000);
  }

  function popOneQuiz(isAuto=false){
    const all = getAllWords();
    if(all.length === 0){ if(!isAuto) toast("단어가 없어!"); return; }

    // Prefer today words if any
    let poolIds = state.today.ids.slice();
    if(poolIds.length < 5){
      poolIds = all.map(w=>w.id);
    }
    const id = poolIds[Math.floor(Math.random()*poolIds.length)];
    const found = findWordById(id);
    if(!found) return;
    const {book, word} = found;

    const mode = Math.random() < 0.5 ? "en2ko" : "ko2en";
    const q = mode === "en2ko" ? word.en : word.ko;
    const a = mode === "en2ko" ? word.ko : word.en;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="flash" id="pq">
        <div class="flash__q">${escapeHtml(q)}</div>
        <div class="flash__a">${escapeHtml(a)}${word.note ? `\n\n메모: ${escapeHtml(word.note)}` : ""}</div>
        <div class="flash__meta">단어장: ${escapeHtml(book.name)} · PoP 퀴즈</div>
      </div>
      <div class="row wrap" style="margin-top:12px">
        <input id="pqAns" class="grow" placeholder="답 입력" autocomplete="off" />
        <button class="btn" id="pqReveal">정답</button>
        <button class="btn primary" id="pqSubmit">제출</button>
      </div>
      <div class="feedback" id="pqFeed"></div>
      <div class="row wrap">
        <button class="btn" id="pqClose">닫기</button>
        <button class="btn" id="pqNext">다른 문제</button>
      </div>
    `;

    const inp = $("#pqAns", wrap);
    const feed = $("#pqFeed", wrap);
    inp.focus();

    wrap.addEventListener("click", (e) => {
      const idd = e.target.id;
      if(idd === "pqReveal"){
        $("#pq", wrap).classList.add("showA");
        feed.innerHTML = `정답: <b>${escapeHtml(a)}</b>`;
      }
      if(idd === "pqSubmit"){
        const user = normalizeText(inp.value);
        if(!user){ toast("답을 입력해줘"); return; }
        const ok = checkAnswer(user, a, mode);
        if(ok){
          state.stats.right++;
          markSeen(word.id, true);
          feed.innerHTML = `<b>정답!</b> ${escapeHtml(a)}`;
        }else{
          state.stats.wrong++;
          markSeen(word.id, false);
          feed.innerHTML = `<b style="color:#fca5a5">오답…</b> 정답: <b>${escapeHtml(a)}</b>`;
        }
        $("#pq", wrap).classList.add("showA");
        save();
      }
      if(idd === "pqClose") closeModal();
      if(idd === "pqNext"){
        closeModal();
        setTimeout(() => popOneQuiz(isAuto), 80);
      }
    });

    inp.addEventListener("keydown", (e) => {
      if(e.key === "Enter") $("#pqSubmit", wrap).click();
    });

    openModal(isAuto ? "PoP 퀴즈" : "한 문제 퀴즈", isAuto ? "자동으로 뜬 문제야" : "지금 바로", wrap);
  }

  // ---------- Utilities ----------
  function shuffle(arr){
    for(let i = arr.length-1; i>0; i--){
      const j = Math.floor(Math.random()*(i+1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  function clamp(n, a, b){
    if(Number.isNaN(n)) return a;
    return Math.max(a, Math.min(b, n));
  }
  function escapeHtml(s){
    return (s ?? "").toString()
      .replaceAll("&","&amp;")
      .replaceAll("<","&lt;")
      .replaceAll(">","&gt;")
      .replaceAll('"',"&quot;")
      .replaceAll("'","&#039;");
  }

  function renderBadges(){
    // home stats
    $("#todayCount").textContent = state.today.ids.length;
  }

  function renderAll(){
    renderHome();
    renderBooks();
    renderToday();
    renderImportPickers();
    renderQuizPickers();
  }

  // ---------- Service worker ----------
  if("serviceWorker" in navigator){
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(()=>{});
    });
  }

  // ---------- init ----------
  function ensureStarterBook(){
    if(state.books.length === 0){
      // create a small starter so UI isn't empty
      const b = createBook("기본 단어장");
      b.words = [
        { id: uid(), en: "accurate", ko: "정확한", note: "예: accurate measurement", addedAt: nowISO(), level:0, right:0, wrong:0, lastSeen:null },
        { id: uid(), en: "achieve", ko: "달성하다", note: "achieve a goal", addedAt: nowISO(), level:0, right:0, wrong:0, lastSeen:null }
      ];
      save();
    }
  }

  ensureStarterBook();
  syncPopTimer();

  const initial = (location.hash || "#home").slice(1);
  go(["home","import","books","today","quiz","settings"].includes(initial) ? initial : "home");
  renderAll();
})();