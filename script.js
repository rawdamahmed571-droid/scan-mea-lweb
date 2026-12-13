// ===== ScanMeal - Complete script.js (Firebase + Gemini AI) =====

// 1) المتغيرات الأساسية
const DEFAULT_GOALS = { cal: 2000, p: 90, c: 250, f: 65 };

let meals = [];
let goals = Object.assign({}, DEFAULT_GOALS);
let profile = {};
let USER = null;
let authReady = false;
let creating = false;
let unsubMeals = null;
let plan = [];
let unsubPlan = null;

const L = () => document.documentElement.lang;

// 2) دوال مساعدة
const $ = id => document.getElementById(id);

const pad = n => ("0" + n).slice(-2);

const dateStr = t => {
    const d = new Date(t);
    return d.getFullYear() + "-" +
        pad(d.getMonth() + 1) + "-" +
        pad(d.getDate());
};

const pick = s => {
    const p = String(s).split("|");
    return (p[L() === "ar" ? 1 : 0] || p[0]).trim();
};

const esc = s => String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[c]));

function msg(id, text, isErr = true) {
    const e = $(id);
    if (!e) return;
    if (!text) {
        e.hidden = true;
        return;
    }
    e.textContent = pick(text);
    e.classList.toggle("err", isErr);
    e.hidden = false;
}

const DAYS = [
    "Saturday|السبت",
    "Sunday|الأحد",
    "Monday|الاثنين",
    "Tuesday|الثلاثاء",
    "Wednesday|الأربعاء",
    "Thursday|الخميس",
    "Friday|الجمعة"
];

const RATING = {
    healthy: "Healthy|صحية",
    moderate: "Moderate|معقولة",
    unhealthy: "Unhealthy|غير صحية"
};

const ACT = {
    low: "Low|منخفض",
    medium: "Medium|متوسط",
    high: "High|عالي"
};

const GOAL = {
    maintain: "Maintain weight|تثبيت الوزن",
    lose: "Lose weight|إنقاص الوزن",
    gain: "Gain weight|زيادة الوزن",
    healthier: "Eat healthier|أكل صحي أكتر"
};

const CONF = {
    low: "Low|منخفضة",
    medium: "Medium|متوسطة",
    high: "High|عالية"
};

// 3) تبديل اللغة
function setLang(l) {
    document.documentElement.lang = l;
    document.documentElement.dir = l === "ar" ? "rtl" : "ltr";

    document.querySelectorAll("[data-t]").forEach(e => {
        const [en, ar] = e.dataset.t.split("|");
        e.textContent = l === "ar" ? ar : en;
    });

    document.querySelectorAll("[data-p]").forEach(e => {
        const [en, ar] = e.dataset.p.split("|");
        e.placeholder = l === "ar" ? ar : en;
    });

    refreshUI();
}

function toggleLang() {
    setLang(L() === "ar" ? "en" : "ar");
}

// 4) تحويل وثيقة الوجبة من Firestore
function normalize(d) {
    return {
        food: d.n || "—",
        rating: d.v || "",
        cal: Math.round(d.k || 0),
        p: d.p || 0,
        c: d.c || 0,
        f: d.f || 0,
        score: d.s || 0,
        t: d.t || 0,
        date: dateStr(d.t || 0)
    };
}

const sum = (arr, key) =>
    arr.reduce((a, m) => a + m[key], 0);

const todayMeals = () =>
    meals.filter(m => m.date === dateStr(Date.now()));

// 5) حساب الأهداف
function calcGoals(p) {
    if (!p || !p.age || !p.height || !p.weight || !p.sex)
        return null;

    const bmr =
        10 * p.weight +
        6.25 * p.height -
        5 * p.age +
        (p.sex === "male" ? 5 : -161);

    const act = {
        low: 1.2,
        medium: 1.55,
        high: 1.725
    }[p.activity] || 1.2;

    const adj = {
        lose: -500,
        gain: 400
    }[p.goal] || 0;

    const min = p.sex === "male" ? 1500 : 1200;

    const cal = Math.round(Math.max(min, bmr * act + adj));

    const protein = Math.round(
        p.weight *
        ((p.goal === "lose" || p.goal === "gain") ? 1.6 : 1.2)
    );

    const fat = Math.round(cal * 0.28 / 9);

    const carbs = Math.max(
        0,
        Math.round((cal - protein * 4 - fat * 9) / 4)
    );

    return {
        cal,
        p: protein,
        c: carbs,
        f: fat
    };
}

// 6) تحميل بيانات المستخدم
function loadUserData() {
    const ref = db.collection("users").doc(USER.uid);

    ref.get().then(doc => {
        profile = doc.exists ? doc.data() : {};

        if (profile.goals)
            goals = Object.assign({}, DEFAULT_GOALS, profile.goals);
        else
            goals = calcGoals(profile) || Object.assign({}, DEFAULT_GOALS);

        refreshUI();

    }).catch(() =>
        msg(
            "app-msg",
            "Could not load your profile. Check your connection or security rules.|ما قدرتش أحمّل بياناتك. اتأكد من النت أو من قواعد الأمان."
        )
    );

    if (unsubMeals) unsubMeals();

    unsubMeals = ref.collection("meals").onSnapshot(snap => {
        meals = snap.docs
            .map(d => normalize(d.data()))
            .sort((a, b) => a.t - b.t);

        msg("app-msg", "");
        refreshUI();

    }, () =>
        msg(
            "app-msg",
            "Could not load meals. Check your connection or security rules.|ما قدرتش أحمّل الوجبات. اتأكد من النت أو من قواعد الأمان."
        )
    );

    if (unsubPlan) unsubPlan();

    unsubPlan = ref.collection("plan").onSnapshot(snap => {
        plan = snap.docs.map(d =>
            Object.assign({ id: d.id }, d.data())
        );
        renderPlan();

    }, () =>
        msg(
            "app-msg",
            "Could not load the planner. Check security rules.|ما قدرتش أحمّل المخطط. اتأكد من قواعد الأمان."
        )
    );
}

// 7) تحديث الشاشة
function refreshUI() {
    showName();
    fillTables();
    fillForms();
    renderPlan();
    drawVisibleCharts();
}

function showName() {
    const name =
        profile.name ||
        (USER && (USER.displayName || USER.email)) ||
        "";

    $("user-name").textContent = name;
    $("pf-name").value = name;
    $("pf-email").value = USER ? USER.email : "";
}

function fillTables() {
    const dot = r =>
        r ? `<span class="tag">${pick(RATING[r] || r)}</span>` : "";

    const row = m =>
        `<tr>
            <td>${esc(pick(m.food))}</td>
            <td>${dot(m.rating)}</td>
            <td>${m.cal}</td>
            <td>${m.date}</td>
        </tr>`;

    const newest = meals.slice().reverse();

    const empty =
        '<tr><td colspan="4" class="empty">' +
        pick("No meals yet|لا توجد وجبات") +
        "</td></tr>";

    $("tbl-recent").innerHTML =
        newest.slice(0, 5).map(row).join("") || empty;

    $("tbl-history").innerHTML =
        newest.map(row).join("") || empty;

    const t = todayMeals();
    const eaten = Math.round(sum(t, "cal"));

    document.querySelectorAll(".js-eaten").forEach(e =>
        e.textContent = eaten
    );

    document.querySelectorAll(".js-left").forEach(e =>
        e.textContent = goals.cal - eaten
    );

    document.querySelectorAll(".js-goal").forEach(e =>
        e.textContent = goals.cal
    );

    const w = (v, g) =>
        Math.min(100, g ? v / g * 100 : 0) + "%";

    $("bar-p").style.width = w(sum(t, "p"), goals.p);
    $("bar-c").style.width = w(sum(t, "c"), goals.c);
    $("bar-f").style.width = w(sum(t, "f"), goals.f);

    $("goal-hint").hidden =
        !!(USER && (profile.goals || calcGoals(profile))) || !USER;
}

function fillForms() {
    $("g-cal").value = goals.cal;
    $("g-p").value = goals.p;
    $("g-c").value = goals.c;
    $("g-f").value = goals.f;

    $("sp-sex").value = profile.sex || "female";
    $("sp-age").value = profile.age || "";
    $("sp-height").value = profile.height || "";
    $("sp-weight").value = profile.weight || "";

    $("sp-activity").value = profile.activity || "medium";
    $("sp-goal").value = profile.goal || "healthier";
    $("sp-allergy").value = profile.allergies || "";

    $("pf-weight").value = profile.weight || "";

    $("pv-body").textContent = [
        profile.age,
        profile.height && profile.height + " cm",
        profile.weight && profile.weight + " kg"
    ].filter(Boolean).join(" · ") || "—";

    $("pv-goal").textContent = pick(GOAL[profile.goal] || "—");
    $("pv-act").textContent = pick(ACT[profile.activity] || "—");
    $("pv-allergy").textContent =
        profile.allergies || pick("None|لا يوجد");
}

// 8) الشارتات
const charts = {};

function lastDays(n) {
    const out = [];

    for (let i = n - 1; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        out.push(dateStr(d.getTime()));
    }

    return out;
}

function drawChart(id, days) {
    const el = $(id);

    if (!el || typeof Chart === "undefined") return;

    if (charts[id]) charts[id].destroy();

    const labels = lastDays(days);

    const data = labels.map(day =>
        Math.round(sum(
            meals.filter(m => m.date === day),
            "cal"
        ))
    );

    charts[id] = new Chart(el, {
        type: "bar",
        data: {
            labels: labels.map(l => l.slice(5)),
            datasets: [{
                label: "kcal",
                data,
                backgroundColor: "#6FA82E",
                borderColor: "#1B4D2B"
            }]
        },
        options: {
            responsive: true
        }
    });
}

function drawVisibleCharts() {
    const id = currentId();

    if (id === "s06") drawChart("c-dash", 7);
    if (id === "s18") drawChart("c-daily", 7);

    if (id === "s19")
        drawChart("c-an", +$("an-range").value || 7);
}

// 9) تسجيل الدخول والحسابات
function authErr(c) {
    return ({
        "auth/email-already-in-use":
            "This email is already registered. Please log in.|الإيميل ده مسجل قبل كده، سجّل دخول.",

        "auth/invalid-email":
            "Invalid email.|الإيميل غير صحيح.",

        "auth/weak-password":
            "Password must be at least 6 characters.|كلمة المرور لازم 6 حروف على الأقل.",

        "auth/user-not-found":
            "Wrong email or password.|الإيميل أو كلمة المرور غلط.",

        "auth/wrong-password":
            "Wrong email or password.|الإيميل أو كلمة المرور غلط.",

        "auth/invalid-credential":
            "Wrong email or password.|الإيميل أو كلمة المرور غلط.",

        "auth/network-request-failed":
            "No internet connection.|مفيش اتصال بالنت.",

        "auth/too-many-requests":
            "Too many attempts. Try again later.|محاولات كتير، جرّب بعد شوية.",

        "auth/operation-not-allowed":
            "Email login is not enabled in Firebase.|تسجيل الدخول بالإيميل مش متفعّل في Firebase.",

        "auth/unauthorized-domain":
            "This domain is not authorized in Firebase.|الدومين ده مش مضاف في Firebase."
    })[c] ||
        ("Something went wrong (" + (c || "unknown") +
            ").|حصلت مشكلة (" + (c || "unknown") + ").");
}

function signUp(e) {
    e.preventDefault();
    msg("su-msg", "");

    const name = $("su-name").value.trim();
    const email = $("su-email").value.trim();
    const pw = $("su-pw").value;

    if (pw !== $("su-pw2").value)
        return msg("su-msg", "Passwords do not match.|كلمتا المرور غير متطابقتين.");

    creating = true;

    auth.createUserWithEmailAndPassword(email, pw)
        .then(cred =>
            cred.user.updateProfile({ displayName: name })
                .then(() =>
                    db.collection("users")
                        .doc(cred.user.uid)
                        .set({
                            name,
                            email,
                            createdAt: Date.now()
                        }, { merge: true })
                )
        )
        .then(() => {
            creating = false;
            loadUserData();
            location.hash = "#s05";
        })
        .catch(err => {
            creating = false;
            msg("su-msg", authErr(err.code));
        });
}

function logIn(e) {
    e.preventDefault();
    msg("li-msg", "");

    const P = firebase.auth.Auth.Persistence;

    auth.setPersistence(
        $("li-remember").checked ? P.LOCAL : P.SESSION
    )
        .then(() =>
            auth.signInWithEmailAndPassword(
                $("li-email").value.trim(),
                $("li-pw").value
            )
        )
        .then(() => {
            location.hash = "#s06";
        })
        .catch(err => msg("li-msg", authErr(err.code)));
}

function resetPw(e) {
    e.preventDefault();
    msg("fp-msg", "");

    auth.sendPasswordResetEmail($("fp-email").value.trim())
        .then(() =>
            msg(
                "fp-msg",
                "Reset link sent. Check your email.|تم إرسال رابط الاستعادة. افحص بريدك.",
                false
            )
        )
        .catch(err => msg("fp-msg", authErr(err.code)));
}

function changePw() {
    if (!USER) return;

    auth.sendPasswordResetEmail(USER.email)
        .then(() =>
            msg(
                "pf-msg",
                "We sent a link to your email to change your password.|بعتنا لينك على إيميلك لتغيير كلمة المرور.",
                false
            )
        )
        .catch(err => msg("pf-msg", authErr(err.code)));
}

function logout() {
    auth.signOut();
    location.hash = "#s03";
}

// 10) حفظ البيانات
function saveUser(data, msgId, next) {
    if (!USER) return;

    db.collection("users").doc(USER.uid).set(data, { merge: true })
        .then(() => {
            Object.assign(profile, data);

            if (data.goals) goals = data.goals;

            refreshUI();

            if (msgId)
                msg(msgId, "Saved ✓|تم الحفظ ✓", false);

            if (next) location.hash = next;
        })
        .catch(() =>
            msg(
                msgId || "app-msg",
                "Could not save. Check your connection.|ما قدرتش أحفظ. اتأكد من النت."
            )
        );
}

function saveSetup(e) {
    e.preventDefault();

    const data = {
        sex: $("sp-sex").value,
        age: +$("sp-age").value || null,
        height: +$("sp-height").value || null,
        weight: +$("sp-weight").value || null,
        activity: $("sp-activity").value,
        goal: $("sp-goal").value,
        allergies: $("sp-allergy").value.trim()
    };

    const g = calcGoals(data);

    if (g) data.goals = g;

    saveUser(data, null, "#s06");
}

function saveGoals(e) {
    e.preventDefault();

    saveUser({
        goals: {
            cal: +$("g-cal").value || 2000,
            p: +$("g-p").value || 0,
            c: +$("g-c").value || 0,
            f: +$("g-f").value || 0
        }
    }, "g-msg");
}

function applyAutoGoals() {
    const g = calcGoals(profile);

    if (!g)
        return msg(
            "g-msg",
            "Complete your profile first (sex, age, height, weight).|كمّل ملفك الأول (الجنس، السن، الطول، الوزن)."
        );

    saveUser({ goals: g }, "g-msg");
}

function saveProfile(e) {
    e.preventDefault();

    const name = $("pf-name").value.trim();

    USER.updateProfile({ displayName: name });

    saveUser({
        name,
        weight: +$("pf-weight").value || null
    }, "pf-msg");
}

// 11) تقييم الوجبة
function scoreMeal(k, p, c, f, i) {
    const tot = p * 4 + c * 4 + f * 9 || 1;

    const pp = p * 4 / tot * 100;
    const pc = c * 4 / tot * 100;
    const pf = f * 9 / tot * 100;

    let sc = 100;

    if (pp < 12) sc -= 18;
    if (pc > 65) sc -= 15;
    if (pf > 38) sc -= 18;
    if (i / Math.max(1, k / 1000) < 10) sc -= 14;

    return Math.max(10, sc);
}

// 12) إضافة وجبة يدوية
function addMeal(e) {
    e.preventDefault();
    msg("am-msg", "");

    if (!USER) return;

    const k = +$("am-k").value || 0;
    const p = +$("am-p").value || 0;
    const c = +$("am-c").value || 0;
    const f = +$("am-f").value || 0;
    const i = +$("am-i").value || 0;

    const s = scoreMeal(k, p, c, f, i);

    const v =
        s >= 80 ? "healthy" :
            s >= 60 ? "moderate" :
                "unhealthy";

    const form = e.target;

    db.collection("users").doc(USER.uid)
        .collection("meals")
        .add({
            n: $("am-name").value.trim(),
            k, p, c, f, i, s, v,
            t: Date.now()
        })
        .then(() => {
            form.reset();
            msg("am-msg", "Meal saved ✓|تم حفظ الوجبة ✓", false);
        })
        .catch(() =>
            msg(
                "am-msg",
                "Could not save. Check your connection or security rules.|ما قدرتش أحفظ. اتأكد من النت أو من قواعد الأمان."
            )
        );
}

// ==================================================
// 13) GEMINI AI - Google Apps Script Web App
// ==================================================

const GEMINI_WEB_APP_URL =
    "https://script.google.com/macros/s/AKfycbxp47a5u0nZ5mcX9s9J-ez30F4-Z2xSondEyTE8hNIdPRqaqc3YCIW6GyPadzAQKHHIoQ/exec";

function callAI(payload) {

    const requestData = Object.assign(
        {
            lang: L(),
            allergies: profile.allergies || ""
        },
        payload
    );

    return fetch(GEMINI_WEB_APP_URL, {
        method: "POST",

        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },

        body: JSON.stringify(requestData)

    })
        .then(response => {
            if (!response.ok)
                throw new Error("Network error: " + response.status);

            return response.json();
        })
        .then(data => {
            if (data.error)
                throw new Error(data.error);

            return data;
        });
}

function aiErr(err) {
    const message = err && err.message ? err.message : "";

    if (message.includes("Failed to fetch"))
        return "Connection failed. Check the AI service.|فشل الاتصال بخدمة الذكاء الاصطناعي.";

    if (message.includes("unauthenticated"))
        return "Please log in again.|سجّل دخول تاني.";

    return "AI error: " + message +
        "|حصل خطأ في الذكاء الاصطناعي: " + message;
}

// 14) تصغير الصورة قبل الإرسال
function resizeImage(file, max = 1024) {
    return new Promise((res, rej) => {

        const img = new Image();
        const url = URL.createObjectURL(file);

        img.onload = () => {
            const k = Math.min(
                1,
                max / Math.max(img.width, img.height)
            );

            const cv = document.createElement("canvas");

            cv.width = Math.round(img.width * k);
            cv.height = Math.round(img.height * k);

            cv.getContext("2d").drawImage(
                img,
                0,
                0,
                cv.width,
                cv.height
            );

            const dataUrl = cv.toDataURL("image/jpeg", 0.8);

            URL.revokeObjectURL(url);

            res({
                dataUrl,
                b64: dataUrl.split(",")[1]
            });
        };

        img.onerror = rej;
        img.src = url;
    });
}

// 15) حالة التحليل
let scan = {
    b64: null,
    text: "",
    portion: "",
    items: [],
    name: "",
    meta: {},
    dirty: false,
    total: null
};

const ZERO = {
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
    sugar: 0,
    sodium_mg: 0
};

// 16) معاينة الوجبة
function goPreview() {
    msg("sc-msg", "");

    const file = $("file").files[0];
    const text = $("sc-text").value.trim();

    if (!file && !text)
        return msg(
            "sc-msg",
            "Add a photo or describe your meal.|ضيف صورة أو اكتب وصف الوجبة."
        );

    scan = {
        b64: null,
        text,
        portion: $("sc-portion").value,
        items: [],
        name: "",
        meta: {},
        dirty: false,
        total: null
    };

    const done = () => {
        $("preview-text").textContent = text;
        location.hash = "#s11";
    };

    if (!file) {
        $("preview").hidden = true;
        return done();
    }

    resizeImage(file)
        .then(r => {
            scan.b64 = r.b64;
            $("preview").src = r.dataUrl;
            $("preview").hidden = false;
            done();
        })
        .catch(() =>
            msg("sc-msg", "Could not read the image.|مقدرتش أقرا الصورة.")
        );
}

// 17) بدء تحليل الوجبة بالـ Gemini
function startAnalysis() {
    if (!scan.b64 && !scan.text) {
        location.hash = "#s10";
        return;
    }

    msg("an-msg", "");
    $("an-back").hidden = true;

    location.hash = "#s12";

    callAI({
        text: scan.text,
        imageBase64: scan.b64,
        mediaType: "image/jpeg",
        portion: scan.portion
    })
        .then(r => {
            applyResult(r);
            location.hash = "#s13";
        })
        .catch(err => {
            msg("an-msg", aiErr(err));
            $("an-back").hidden = false;
        });
}

// 18) استقبال نتيجة Gemini
function applyResult(r) {

    if (!r || !Array.isArray(r.items))
        throw new Error("Invalid AI response format");

    scan.name = r.meal_name || "Meal";

    scan.meta = {
        confidence: r.confidence || "",
        notes: r.notes || "",
        warn: r.allergy_warning || ""
    };

    scan.items = r.items.map(i => ({
        name: i.name || "",
        grams: Number(i.grams) || 0,
        per: i.per_100g || Object.assign({}, ZERO)
    }));

    scan.dirty = false;

    renderFoods();
}

// 19) عرض الأطعمة المكتشفة
function renderFoods() {
    $("tbl-foods").innerHTML = scan.items.map((it, i) =>
        `<tr>
            <td>
                <input value="${esc(it.name)}"
                    onchange="editName(${i},this.value)">
            </td>
            <td>
                <input type="number" min="0"
                    value="${it.grams}"
                    oninput="editGrams(${i},this.value)">
            </td>
            <td>
                <button type="button"
                    class="btn alt"
                    style="padding:0 .5rem;margin:0"
                    aria-label="Remove"
                    onclick="delFood(${i})">×</button>
            </td>
        </tr>`
    ).join("");
}

function editName(i, v) {
    scan.items[i].name = v.trim();
    scan.dirty = true;
}

function editGrams(i, v) {
    scan.items[i].grams = +v || 0;
}

function delFood(i) {
    scan.items.splice(i, 1);
    renderFoods();
}

function addFood() {
    scan.items.push({
        name: "",
        grams: 100,
        per: Object.assign({}, ZERO)
    });

    scan.dirty = true;
    renderFoods();
}

// 20) تأكيد الأطعمة
function confirmFoods() {
    msg("fd-msg", "");

    scan.items = scan.items.filter(i => i.name.trim());

    if (!scan.items.length)
        return msg(
            "fd-msg",
            "Add at least one food.|ضيف أكلة واحدة على الأقل."
        );

    if (!scan.dirty)
        return showResults();

    msg("an-msg", "");
    $("an-back").hidden = true;

    location.hash = "#s12";

    const text = scan.items
        .map(i => i.name + " " + i.grams + " g")
        .join(", ");

    callAI({ text })
        .then(r => {
            applyResult(r);
            showResults();
        })
        .catch(err => {
            msg("an-msg", aiErr(err));
            $("an-back").hidden = false;
        });
}

// 21) حساب الإجمالي
function totals() {
    const t = Object.assign({}, ZERO);

    scan.items.forEach(it => {
        for (const k in t) {
            t[k] += (it.per[k] || 0) * it.grams / 100;
        }
    });

    for (const k in t) {
        t[k] = Math.round(t[k] * 10) / 10;
    }

    return t;
}

// 22) عرض النتائج
function showResults() {
    const t = totals();

    scan.total = t;

    $("r-kcal").textContent = Math.round(t.calories);
    $("r-p").textContent = t.protein + " g";
    $("r-c").textContent = t.carbs + " g";
    $("r-f").textContent = t.fat + " g";
    $("r-fiber").textContent = t.fiber + " g";
    $("r-sugar").textContent = t.sugar + " g";
    $("r-sodium").textContent = Math.round(t.sodium_mg) + " mg";

    const parts = [];

    if (scan.meta.warn)
        parts.push("⚠️ " + scan.meta.warn);

    if (scan.meta.notes)
        parts.push(scan.meta.notes);

    if (scan.meta.confidence) {
        parts.push(
            pick("Confidence|الثقة") + ": " +
            pick(CONF[scan.meta.confidence] || scan.meta.confidence)
        );
    }

    const n = $("r-note");

    n.textContent = parts.join(" • ");
    n.hidden = !parts.length;

    msg("rs-msg", "");

    location.hash = "#s14";
}

// 23) حفظ الوجبة المحللة
function saveAnalyzed() {
    if (!USER || !scan.total) return;

    const t = scan.total;

    const k = Math.round(t.calories);
    const p = t.protein;
    const c = t.carbs;
    const f = t.fat;
    const i = t.fiber;

    const s = scoreMeal(k, p, c, f, i);

    const v =
        s >= 80 ? "healthy" :
            s >= 60 ? "moderate" :
                "unhealthy";

    db.collection("users").doc(USER.uid)
        .collection("meals")
        .add({
            n: scan.name || "Meal",
            k, p, c, f, i, s, v,
            t: Date.now()
        })
        .then(() => {
            location.hash = "#s06";
        })
        .catch(() =>
            msg(
                "rs-msg",
                "Could not save. Check your connection or security rules.|ما قدرتش أحفظ. اتأكد من النت أو من قواعد الأمان."
            )
        );
}

// 24) الإدخال اليدوي بالذكاء الاصطناعي
function aiFill() {
    msg("am-msg", "");

    const text = $("ai-text").value.trim();

    if (!text)
        return msg(
            "am-msg",
            "Describe the meal first.|اكتب وصف الوجبة الأول."
        );

    msg("am-msg", "Calculating...|بنحسب...", false);

    callAI({ text })
        .then(r => {

            $("am-name").value = r.meal_name || "";

            $("am-k").value = r.calories || 0;
            $("am-p").value = r.protein || 0;
            $("am-c").value = r.carbs || 0;
            $("am-f").value = r.fat || 0;
            $("am-i").value = r.fiber || 0;

            msg(
                "am-msg",
                "Review the numbers, then press Save.|راجع الأرقام وبعدين اضغط حفظ.",
                false
            );

        })
        .catch(err => msg("am-msg", aiErr(err)));
}

// 25) مخطط الوجبات
function renderPlan() {
    const body = $("plan-body");

    if (!body) return;

    body.innerHTML = DAYS.map((d, di) =>
        "<tr><td>" + pick(d) + "</td>" +

        ["breakfast", "lunch", "dinner"].map(s =>
            "<td>" +
            plan.filter(x => x.day === di && x.slot === s)
                .map(x =>
                    `<div>
                        ${esc(x.name)}
                        <button type="button"
                            class="btn alt"
                            style="padding:0 .5rem;margin:0"
                            aria-label="Remove"
                            onclick="delPlan('${esc(x.id)}')">×</button>
                    </div>`
                ).join("") +
            "</td>"
        ).join("") +

        "</tr>"
    ).join("");
}

function addPlan(e) {
    e.preventDefault();
    msg("pl-msg", "");

    if (!USER) return;

    db.collection("users").doc(USER.uid)
        .collection("plan")
        .add({
            day: +$("pl-day").value,
            slot: $("pl-slot").value,
            name: $("pl-name").value.trim(),
            t: Date.now()
        })
        .then(() => {
            $("pl-name").value = "";
            msg("pl-msg", "Added ✓|تمت الإضافة ✓", false);
        })
        .catch(() =>
            msg(
                "pl-msg",
                "Could not save. Check your connection or security rules.|ما قدرتش أحفظ. اتأكد من النت أو من قواعد الأمان."
            )
        );
}

function delPlan(id) {
    if (!USER) return;

    db.collection("users").doc(USER.uid)
        .collection("plan")
        .doc(id)
        .delete()
        .catch(() =>
            msg("pl-msg", "Could not delete.|ما قدرتش أحذف.")
        );
}

// 26) التنقل بين الشاشات
const publicIds = ["s01", "s02", "s03", "s04"];

const currentId = () =>
    ((location.hash || "#s01").slice(1));

const needsLogin = id =>
    !publicIds.includes(id);

function route() {
    const id = currentId();

    if (needsLogin(id)) {
        if (!authReady) return;

        if (!USER) {
            location.hash = "#s03";
            return;
        }
    }

    const scr = $(id) || $("s01");

    document.querySelectorAll(".screen").forEach(s =>
        s.classList.remove("show")
    );

    scr.classList.add("show");

    document.body.classList.toggle(
        "public",
        publicIds.includes(scr.id)
    );

    document.querySelectorAll(".side a").forEach(a =>
        a.classList.toggle(
            "on",
            a.getAttribute("href") === "#" + scr.id
        )
    );

    drawVisibleCharts();

    window.scrollTo(0, 0);
}

window.addEventListener("hashchange", route);

// 27) متابعة حالة تسجيل الدخول
auth.onAuthStateChanged(u => {

    USER = u;
    authReady = true;

    if (u) {
        if (!creating)
            loadUserData();
    } else {

        if (unsubMeals)
            unsubMeals();

        unsubMeals = null;

        if (unsubPlan)
            unsubPlan();

        unsubPlan = null;

        plan = [];
        meals = [];
        profile = {};

        goals = Object.assign({}, DEFAULT_GOALS);

        refreshUI();
    }

    route();
});

// 28) بدء التطبيق
window.addEventListener("DOMContentLoaded", () => {
    setLang("en");
    route();
});