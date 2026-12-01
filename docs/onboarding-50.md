# MentionMoth onboarding: 50 improvements

Scope: an approved first-time user, an organization owner, an invited teammate, and a returning user trying to finish a first report. Hosted access remains gated; this does not enable public signup, payments, or model spend.

## Account and first organization
1. Explain what an organization does on the empty home.
2. Add a clear first-organization action.
3. Keep organization creation available after the first org exists.
4. Default a suggested slug from the entered name.
5. Stop overwriting the slug when the user edits it.
6. Validate name and slug with matching server rules.
7. Explain a duplicate slug next to the form.
8. Prevent repeat submissions while creating.
9. Preserve the draft after an error.
10. Bind the verified actor as owner in the creation transaction.
11. Reject unapproved or unverified sessions and localhost hosted shims.
12. Enforce same-origin JSON mutations.
13. Bound request size and organization creation to prevent accidental bulk creation.
14. Confirm the created org by navigating to its membership-scoped URL.
15. Explain when sign-up is awaiting access rather than presenting a dead end.

## Team onboarding
16. Show team setup from the new organization, not a different provider's directory.
17. Verify that invitation management belongs to an organization owner/admin.
18. Make the invited email and member role obvious.
19. Reject invalid addresses on both sides.
20. De-duplicate active invitations for a normalized email address.
21. Show when an invitation expires.
22. Offer safe, explicit copy-link sharing.
23. Store only a hash of the invitation secret.
24. Require the recipient's verified email to match before acceptance.
25. Make redemption single-use and safe under concurrent requests.
26. List status: pending, accepted, expired, revoked.
27. Let authorized org managers revoke a pending invitation.
28. Give expired, wrong-account, signed-out, and already-accepted states clear next steps.
29. Send a redeemed user into the correct organization.
30. Keep collection sizes and exceptional errors bounded and avoid exposing secrets.

## First project and first report
31. Show a clear project action on the empty organization.
32. Keep that action on the populated organization.
33. Preselect the current organization when creating from its page.
34. Explain website/domain as the starting input.
35. Make AI autofill optional rather than a prerequisite.
36. Keep manual entry available when autofill fails.
37. Preserve user-written answers when retrying autofill.
38. Preview the initial project inputs in plain language.
39. Keep the selected organization in the newly created project's link.
40. Show where to add the first buyer questions.
41. Show where to choose a small initial model set.
42. Explain web on/off comparisons without claiming that an answer proves training-data presence.
43. Show how to preview check credits before any run.
44. Explain that nothing runs automatically during setup.
45. Point to the first report once a run exists.
46. Keep progress derived from saved project data across reloads.
47. Give an explicit retry link for a failed first run.
48. Offer a compact mobile-friendly checklist.
49. Provide a dismissible completed state without altering reports or settings.
50. Test the first-session flow, isolation, and resumed setup with automated checks.
