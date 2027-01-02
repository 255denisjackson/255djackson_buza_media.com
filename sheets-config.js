/* Buza Media — Google Sheets backend config.
   1. Deploy the Apps Script project in apps-script/ as a Web App (see apps-script/README.md).
   2. Paste the Web App URL below (it ends with /exec).
   3. ADMIN_TOKEN is only needed if you call admin actions from the browser console;
      the normal website buttons send it via the token saved here. Keep this token private
      like a password — anyone with it can post/edit through the Sheet.
   While BUZA_SHEET_API_URL is empty, the site keeps using Supabase (nothing breaks).
   Once it is set, the fetch-trending / search-news / social-poster buttons use Apps Script. */
window.BUZA_SHEET_API_URL = 'https://script.google.com/macros/s/AKfycbyiLSdsBljTj4vo3RuZAR_U10DJtG9ldUj-WMDuOK2DuhAoD8doXpF_mYiJf7VIkT5s7A/exec'; // Apps Script Web App (deployed 2026-12-23)
window.BUZA_SHEET_ADMIN_TOKEN = ''; // same value as the ADMIN_TOKEN Script Property
