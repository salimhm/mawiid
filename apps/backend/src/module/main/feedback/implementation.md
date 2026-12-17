# Feedback implementation

## Implemented

- `POST /feedback` receives the feedback a user sends from the "meeting ended" page and emails it to the app mailbox.
- The recipient is `FEEDBACK_EMAIL`, or `SMTP_FROM` when it is not set. The request body never chooses the recipient.
- The email has the user's email as `Reply-To`, so the team can answer the user directly.
- Tags are validated against `enum_feedback_tag` (`@lib/enum.lib`) and shown with readable labels in the email. Repeated tags are removed. A blank comment becomes `null`.
- Limit: 5 feedbacks per user per hour (Redis counter `rate:feedback:<user_id>`).
- Frontend: `frontend/src/pages/meetEndedPage/meetEndedPage.jsx` calls `api.createFeedback`, shows "Sending…", and only shows the thank-you message once the email is sent.

## Missing

- Feedback is not stored in the database, only emailed. A `feedback` table is needed for history or statistics.
- `room_uid` is only checked to be a UUID. The backend does not check that the user was in that meeting.

## Endpoint

### `POST /feedback`

- Auth: `Authorization: Bearer <access_token>` (any signed-in user).
- Body:

| Field              | Type                         | Required | Rules                                                                                                       |
| ------------------ | ---------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `feedback_rating`  | integer                      | yes      | 1 to 5                                                                                                      |
| `feedback_tags`    | string[]                     | no       | `audio_quality`, `video_quality`, `connection_stability`, `live_translation`, `screen_sharing`, `easy_to_use` |
| `feedback_comment` | string                       | no       | at most 500 characters                                                                                      |
| `room_uid`         | string                       | no       | UUID of the meeting                                                                                         |

Example request:

```http
POST /feedback
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "feedback_rating": 4,
  "feedback_tags": ["audio_quality", "live_translation"],
  "feedback_comment": "Translation was fast.",
  "room_uid": "7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21"
}
```

Expected `200`:

```json
{
  "data": {
    "feedback_rating": 4,
    "feedback_tags": ["audio_quality", "live_translation"],
    "feedback_comment": "Translation was fast.",
    "room_uid": "7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21"
  }
}
```

Errors:

| Status | Code                | When                                            |
| ------ | ------------------- | ----------------------------------------------- |
| 401    | `invalid-token`     | Missing or invalid access token                 |
| 403    | `forbidden`         | The user no longer exists                       |
| 422    | `validation-error`  | Rating outside 1 to 5, unknown tag, comment too long, invalid `room_uid` |
| 429    | `too-many-requests` | More than 5 feedbacks in an hour                |
| 503    | `email-unavailable` | SMTP not configured or the email was rejected   |

Email received (subject `Mawiid feedback: 4/5 (Very good)`):

```text
A user sent feedback after a meeting.

Rating: 4/5 (Very good)
What stood out: Audio quality, Live translation
Comment:
Translation was fast.

User: Sara Alaoui (#12)
Email: sara@example.com
Meeting: 7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21
```

## How to test

- Unit tests: `bun test src/module/main/feedback src/module/main/email` (from `apps/backend`).
- Manually: end or leave a meeting, rate it on the "meeting ended" page, pick tags, add a comment and press "Send feedback". The mailbox in `FEEDBACK_EMAIL` (or `SMTP_FROM`) receives the email.
