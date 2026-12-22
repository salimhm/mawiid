# User

Your own account, for the profile page. Every route uses the signed-in user (`lib_jwt`): nobody can
read or change another person's account here.

| Method | Path       | Body                                                         | Returns |
| ------ | ---------- | ------------------------------------------------------------ | ------- |
| GET    | `/user/me` | none                                                         | the account, same fields as a sign-in's `user` |
| PATCH  | `/user/me` | any of `user_first_name`, `user_last_name`, `user_language`  | the updated account |

- Names are 1 to 64 characters, trimmed, and must contain something other than spaces.
- `user_language` is the caption language a meeting starts with: `en`, `fr`, `ar` or `ar-MA`, the
  list in the meeting's language menu. It applies from the next meeting joined.
- Username, email and phone are how a person signs in and are not changed here. Other fields in
  the body are dropped. A body with nothing to change gets `422 validation-error`.
- The password changes through the emailed reset link (`POST /auth/password/forgot`).
- The password hash and session version are never returned.

The meeting history on the profile page is `GET /anis/meetings`. It holds facts only (date, title,
role, recap status, your own agenda count): no speaking time, engagement score or sentiment
(MAWIID-AI-BOOK §3 red line 10, §13, §19).
