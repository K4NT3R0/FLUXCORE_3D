// Configuracion de AdMob por defecto en el repositorio (SIEMPRE modo pruebas).
// GitHub Actions inyecta los IDs reales EXCLUSIVAMENTE en Fase 2 al compilar el .aab de Google Play.
window.FLUXCORE_ADMOB_CONFIG = {
  bannerId: "ca-app-pub-3940256099942544/6300978111",
  interstitialId: "ca-app-pub-3940256099942544/1033173712",
  rewardedId: "ca-app-pub-3940256099942544/5224354917",
  isTesting: true,
  testingDevices: []
};
