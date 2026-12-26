# Ladno API contract

All routes are under `/api`; dates are `YYYY-MM-DD`, timestamps UTC ISO-8601, money is integer kopecks, allocation shares are integer basis points totaling 10000. Private responses use `Cache-Control: no-store`. Mutations require JSON, an allowed `Origin`, session cookie, and `X-CSRF-Token` (except setup/login/invitation acceptance, which require JSON and Origin). Errors are `{code,message,field_errors?,current_version?}`.

Authentication: `GET /setup/status`; `POST /setup {bootstrap_token,household_name,name,login,password}`; `POST /auth/login {login,password}`; `GET /auth/me`; `POST /auth/logout`; `POST /auth/change-password {current_password,new_password}`. Successful setup/login/join set the session cookie. `GET/PATCH /household`; `POST /invitations`; `POST /invitations/accept {token,name,login,password}`.

Categories: `GET/POST /categories`; `PATCH /categories/{id}` and `POST /categories/{id}/archive|unarchive`, with `expected_version` on edits.

Presets: `GET/POST /presets`; `GET/PATCH /presets/{id}`; `POST /presets/{id}/archive|unarchive`; `PUT /presets/{id}/favorite {favorite,position}`; `PUT|DELETE /presets/{id}/rating/me`; `POST /presets/{id}/ratings/me/backfill {value,event_ids,expected_version}`. A preset accepts title, unit, description, category_id, mode (`base|extra`), amount_minor, beneficiary (`user id|both|null`), default allocations, and schedule (`weekdays|monthly|null`). Semantic changes create a definition revision and reset future ratings/agreement.

Weight agreement: `POST /presets/{id}/weight-proposals {value,scope,target_definition_revision,backfill_event_ids}`; `POST /weight-proposals/{id}/accept|reject|cancel {expected_version}`. Acceptance must be by the other member.

Events: `GET/POST /events`; `GET/PATCH /events/{id}`; `POST /events/{id}/cancel`; `PUT /events/{id}/rating/me`; `PUT|DELETE /events/{id}/reaction/me`; `GET /events/{id}/history`. Creation supports `{preset_id,expected_preset_version,occurred_on,allocations,amount_minor,beneficiary,comment,task_id?,occurrence_date?,intent:"quick"|"standalone",idempotency_key}`. `use_defaults:true` resolves allocations/date/amount on the server. Lists return `{items,total,limit,offset}`.

Tasks: `GET/POST /tasks`; `PATCH /tasks/{id}`; `POST /tasks/{id}/complete|skip|reopen`. Agenda: `GET /agenda?from=&to=`; `POST /agenda/{preset_id}/{date}/complete|skip|reopen`. Completion bodies use event creation fields including the idempotency key.

Shopping: `GET/POST /shopping`; `PATCH /shopping/{id}`; `POST /shopping/{id}/purchase|reopen`; `DELETE /shopping/{id}`; `POST /shopping/clear-purchased`.

Reports: `GET /reports/contribution?from=&to=&view=agreed|personal&viewer_id=&category_id=`; `GET /reports/extras`; reports use all matching events, never list pagination. `GET /export/json`; `GET /health`.


Activity: `GET /activity/reactions?limit=20&offset=0` returns `{items,total,limit,offset,unread,through}`. Each item includes the current reaction, sender, event snapshot, UTC `created_at` (time of last reaction change), `incoming`, and `unread`. Incoming means a reaction by the other participant on an event with a positive allocation for the current user. Deleted events/reactions are excluded. Repeating the same reaction is idempotent; changing kind updates its timestamp. `POST /activity/reactions/seen {through}` acknowledges all incoming reactions through the returned timezone-aware timestamp. Acknowledgements are monotonic, server-persisted per user and capped at server time.

`GET /activity/progress` returns current/best streak, personal event total, the last seven Moscow calendar dates, and six achievements with value, target and unlocked state. Actual positive allocations determine participation, not recorder or assignee. Multiple events on one date count as one streak day; yesterday's streak remains active today. Future/cancelled events are excluded. Achievements are derived, not immutable awards; deletion/cancellation can reverse them. Tasks and agenda items include `completion` with the actual event and allocations, or null.
