# Admin Operations Desk

Run `node src/cli.mjs studio`, select **Admin Operations Desk**, and choose a
**Demo identity** before opening Preview. These are fictional, locally
selectable accounts. They cannot grant real system access.

1. Choose **Mia · Requester**. Submit a request, then open **Decision history**.
   Mia sees her own records and has no decision controls.
2. Choose **Taylor · Requester and reviewer**. Taylor can submit and review
   other people's requests, but cannot approve or decline Taylor's own
   workspace request.
3. Choose **Devon · Reviewer**. Devon can see the whole queue, confirm the
   review, and approve or decline a request. The detail page records the
   decision state, reviewer ID, and timestamp.

The server obtains the actor from the session, not from fields in the
blueprint, request form, or client-supplied role headers. It verifies the app
and workflow policy on every read and write. Direct form submissions are
subject to the same checks as the buttons.

## Host integration boundary

The normal CLI does not ship a sign-in screen or identity-provider connection.
A host can pass an `authenticate(request)` function to `createAppServer`. It
must verify a trusted authentication session and return `{ id, roles }` or
`null`. Do not construct an actor from unverified headers, query parameters,
or role claims. Studio's fictional sessions exist only in the disposable
Admin Operations preview and must not be used as production authentication.

Without an authenticated actor, a protected app refuses access. A roles list
must be explicit at the app level (read and write) and on each protected
workflow (submit and review). Reviewers can read all records of their protected
workflow; submitters can read only their own. Owners cannot review their
own requests even with reviewer permission. Records without a valid owner
cannot be reviewed until the operator migrates them. Protected workflows
don't permit automatic state changes in this version.

This is server-side authorization for local workflows, not an identity
provider, a production multi-user service, or a tamper-evident audit system.
