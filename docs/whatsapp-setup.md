# Connect WhatsApp (official, direct from Meta)

Allow about an hour of clicking, plus waiting for Meta to verify the business.

Two rules first:

- **Use a number that is not active on any WhatsApp app.** If it is, delete the WhatsApp account inside that phone first (Settings, Account, Delete my account). Its old chats are lost, so a fresh SIM is easier.
- **Only one system may answer a number.** If any other bot or server is linked to it, switch that off first, or customers get two replies.

## Part 1. In Meta Business settings (business.facebook.com/settings)

1. Pick the business that owns the app **Kiwik Digital Marketing**.
2. **Accounts, WhatsApp accounts, Add, Create a new WhatsApp account.** Name it Glentree Homes.
3. Open it, choose **Phone numbers, Add**. Display name: Glentree Homes. Enter the number and the code Meta sends to it.
4. **Users, System users, Admin-Kiwik, Assign assets, WhatsApp accounts.** Pick Glentree Homes and turn on full control.
5. **Accounts, Apps, Kiwik Digital Marketing, Connected assets.** Add the same WhatsApp account.
6. Add a payment method in WhatsApp Manager. Meta bills approved template messages directly.
7. In **Security Centre**, start business verification. It can take a few days. Until it is done, Meta limits how many people you can message first.

## Part 2. Copy two numbers

In WhatsApp Manager, open the phone number and copy the **Phone number ID** and the **WhatsApp business account ID**. They are not secret. Send both to whoever maintains the dashboard.

They go in `.env` and in the live site's settings as `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_BUSINESS_ACCOUNT_ID`.

## Part 3. Turn on incoming messages (after the new version is live)

1. Open developers.facebook.com, **My Apps, Kiwik Digital Marketing, WhatsApp, Configuration**.
2. Callback URL: `https://villa-os-lvbv.vercel.app/api/osf/whatsapp`
3. Verify token: the value of `WHATSAPP_VERIFY_TOKEN` in `.env`. The live site must have the same value.
4. Press **Verify and save**, then switch on **messages** in the list below it.
5. At the top of the page, set the app to **Live**.

## Part 4. Check it

`npm run whatsapp:check` lists what is done and what is left.
`npm run whatsapp:check -- --subscribe` also switches on incoming messages for the account.

Then send "Hi" to the number from another phone. It should appear in the dashboard under WhatsApp. Reply from there.

## Good to know

- You can reply freely for 24 hours after a customer's last message. After that only a template approved by Meta is delivered. Create templates in WhatsApp Manager, Message templates.
- Never paste the access token or app secret into a chat or email.
