# Church Ministry Hub

Start `node src/cli.mjs studio`, choose **Church Ministry Hub** from the
starter gallery, and open **Preview**. This is a fictional two-service roster
with synthetic names and five serving slots.

## Try the Sunday rota

1. Open **Ministry overview**. The starter begins with two open and three
   covered slots across morning and evening services.
2. In **Coordinator roster**, filter the service to **Dec 13 · Sunday morning**
   and the volunteer to **Unassigned**, then apply the filters. Open **Greeter
   · west doors** and save **Taylor Quinn** as the volunteer. The roster
   preserves the filters, so the filled slot drops out of the open list.
3. Open **Volunteer assignments** in the phone preview. Filter for Taylor
   and the morning service, then open the assignment. The same record supplies
   the role, arrival time, meeting point, and notes. This view has no write action.
4. Use **Plan a service** (or **Plan next service** from the overview) to schedule
   a new service from scratch or copy serving slots from an earlier service.
   By default, copied slots start unassigned so the coordinator can fill them
   for the new week; check **Keep assigned volunteers from the earlier service**
   to carry existing volunteers over as well. Date and time are validated by
   the server; the times represent local wall-clock times at the campus, with
   no timezone conversions or automatic recurring rules.

The server prevents duplicate role labels within a service and stops the same
volunteer from taking two slots in that service, both on manual edits and when
copying slots. Separate services are allowed. The dashboard counts all services
in the draft, not just the selected roster filter.

The coordinator and volunteer pages are different views, **not authenticated
roles or private accounts**. The local template does not send messages, collect
contact or children's information, or make a preview roster permanent. Export
includes the app definition, never the preview records or synthetic names.
