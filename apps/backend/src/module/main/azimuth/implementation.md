# Azimuth catalog implementation

The catalog lists the views Azimuth may read and who may read them. It lives in the main database because a view belongs to an organization, not to a meeting. The gate and the agent read it through `service_azimuth_catalog` only.

## Implemented

- Table `azimuth_view` (main migration `20261211120000_add_azimuth_catalog`): one approved definition of a warehouse view.
  - `azimuth_view_uid`: the `view_id` the planner and the gate use, e.g. `sales_by_city_quarter`.
  - `azimuth_view_title` (`{ en, fr?, ar? }`), `azimuth_view_description`, `azimuth_view_grain` ("one row per city and quarter").
  - `azimuth_view_terms`: words that route a data question to Azimuth and point to this view (`sales`, `ventes`, `مبيعات`…). Arabic terms match with or without the article (`مبيعات` matches `المبيعات`).
  - `azimuth_view_source`: `schema.view` in the warehouse. Never shown to the model.
  - `azimuth_view_columns`: see below.
  - `azimuth_view_status`: `draft` or `approved`; only `approved` views exist for Azimuth and the gate. `azimuth_view_version` goes up on every update; the gate writes it in its audit.
- Table `azimuth_grant`: who may read a view. `azimuth_grant_subject_type` is `department` or `user`. A department grant counts only for that department's members, and only when the department is in the view's organization. A user grant wins over a department grant. One live grant per view and subject.
- `service_azimuth_catalog`:
  - `find_granted(user_id)`: the approved views a user can read, with the grant id. Used by the tools `catalog_list_views` and `catalog_describe_view` (Tool Broker, audited) and by the gate.
  - `find_view(view_id)` (approved only), `find_grant(view, user_id)`, `find_approved()` (for the router's catalog terms, cached 60 s in the agent), `find_by_uid`.
  - `create_view`, `update_view` (version + 1), `find_grant_row`, `create_grant`.
  - A row whose JSON does not parse is logged by uid and treated as missing: it never reaches the model or the gate.

### Column definition

| Field         | Type     | Default | Notes                                                                         |
| ------------- | -------- | ------- | ----------------------------------------------------------------------------- |
| `name`        | string   |         | Shown to the model, `snake_case`                                              |
| `source`      | string   | `name`  | Column name in the warehouse view, if different. Never shown to the model      |
| `type`        | enum     |         | `text`, `number`, `money`, `date`, `quarter`                                  |
| `unit`        | string   | `null`  | Written after the figure (`MAD`)                                              |
| `description` | string   | `""`    | Up to 200 characters, shown to the model                                      |
| `masked`      | boolean  | `false` | Returned as a pseudonym; never a filter or an order                           |
| `filterable`  | boolean  | `false` | Can be used in a filter                                                       |
| `values`      | string[] | `null`  | The allowed values of a text column; the planner must pick one, the gate fixes the spelling |
| `tags`        | string[] | `[]`    | Free labels                                                                   |

## Missing

- No HTTP endpoints for views and grants, and no approval screen: the seed script (below) or SQL for now. Who approves (`azimuth_view_approved_by`) is not checked against a role.
- Sagin's real demo view and its approval.
- Deleting a view or a grant is a `deleted_at` set by hand.

## Endpoints

None. The catalog is read by the gate (`src/module/main/gate/`) and the agent (`agents/azimuth/`).

## How to test

- Tests (from `apps/backend`): `bun test agents/tools/azimuth_tool src/module/main/gate` (granted views, cross-organization grants, drafts, columns without `source`).
- Seed the demo view (matches `infra/compose/warehouse-demo/init.sql`), approved, with a grant:

```sh
bun run azimuth:seed --organization 1 --department 3
bun run azimuth:seed --organization 1 --user 12 --approved-by 12
```

Expected output:

```text
Created view sales_by_city_quarter (version 1, approved) from analytics.v_sales_by_city_quarter
Grant grant_3f9c2a71b0de: department 3
```

Run again, it prints `Updated view … (version 2, approved)` and keeps the same grant. It refuses an unknown organization, a department of another organization, or a view uid already used by another organization.
