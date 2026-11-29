import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";

const firebaseConfigProd = {
  apiKey: "AIzaSyA3TGpzwNjAz7f3NhBOll8e5gxzPbaM1FM",
  authDomain: "calculadora-medias.firebaseapp.com",
  projectId: "calculadora-medias",
  storageBucket: "calculadora-medias.firebasestorage.app",
  messagingSenderId: "800453103423",
  appId: "1:800453103423:web:ba5921cdc7aaa9413e0d8a",
  measurementId: "G-T8E85KH615",
};

const firebaseConfigDev = {
  apiKey: "AIzaSyDfHCB7Zvz7JJsSDj8iwtc687nRSg6BnaI",
  authDomain: "testes-3f44e.firebaseapp.com",
  projectId: "testes-3f44e",
  storageBucket: "testes-3f44e.firebasestorage.app",
  messagingSenderId: "833565327154",
  appId: "1:833565327154:web:58eee68ac5b81fdb71612b",
  measurementId: "G-M12HXN869H"
};


const PROD_HOST = new Set([
  "calculadora-medias-universitarias.vercel.app"
]);

const isLocalhost = [
  "localhost",
  "127.0.0.1"
].includes(location.hostname);

const isProd = PROD_HOST.has(location.hostname);
const isDev = !isProd;

const environment = isProd ? "production" : "development";

const firebaseConfig = isProd
  ? firebaseConfigProd
  : firebaseConfigDev;

const app = initializeApp(firebaseConfig);

const emulatorHost = isLocalhost ? location.hostname : null;

// ==========================================
// VALIDAÇÃO DO AMBIENTE
// ==========================================

if (app.options.projectId !== firebaseConfig.projectId) {
  throw new Error("[CMU] Projeto Firebase incorreto!");
}

if (!app.options.measurementId) {
  console.warn("[CMU] Measurement ID não configurado.");
}

console.info("[CMU] Firebase inicializado:", {
  environment,
  hostname: location.hostname,
  projectId: app.options.projectId,
  measurementIdConfigured: Boolean(app.options.measurementId),
  emulatorHost
});

export {
  app,
  emulatorHost,
  isLocalhost,
  isProd,
  isDev,
  environment
};
