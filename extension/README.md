# Browser extension

Checks a website's terms or privacy policy before you press "I agree", using the same reviewer as the app.

1. Start the app, so that http://localhost:3000 answers.
2. Open `chrome://extensions` in Chrome or Edge and turn on **Developer mode**.
3. Choose **Load unpacked** and pick this folder.
4. Open a page of terms, click the extension, and press **Check this page**.

For a hosted copy of the app, put its https address under **Server address**.

It can read a page only after you click it (`activeTab`), and it stores nothing except its two settings. The page's text goes to your server's `/api/v1/terms`, which passes it to Gemini and keeps only how long it took and what it cost.
