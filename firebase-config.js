// ===== firebase-config.js =====
// الملف ده بيوصّل الداشبورد بنفس مشروع Firebase اللي في تطبيق صحتك في طبقك.
// لازم يتحمّل بعد سكريبتات Firebase وقبل script.js

const firebaseConfig = {
    apiKey: "AIzaSyBRK0HoOQBRL9iK304crMxYMBaQlkdbx-0",
    authDomain: "nutrition-2dcc2.firebaseapp.com",
    projectId: "nutrition-2dcc2",
    storageBucket: "nutrition-2dcc2.firebasestorage.app",
    messagingSenderId: "662561381770",
    appId: "1:662561381770:web:0828ba51454f1fa09e3c73"
};

firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();        // تسجيل الدخول والحسابات
const db = firebase.firestore();     // قاعدة البيانات (Firestore)

