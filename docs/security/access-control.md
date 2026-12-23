# Account access control

This policy describes server-enforced access for account and community operations. Paid membership is an entitlement separate from verified registration; current voting, shop submission, comments, saved shops, and collections remain available to active email-verified accounts without requiring a paid membership.

| Capability                                        | Guest             | Registered, unverified | Registered, email-verified | Paid member      | Administrator                                          |
| ------------------------------------------------- | ----------------- | ---------------------- | -------------------------- | ---------------- | ------------------------------------------------------ |
| Public map and public content                     | Read              | Read                   | Read                       | Read             | Read                                                   |
| Read or change own profile                        | No account access | Own profile only       | Own profile only           | Own profile only | Own profile and authorized account administration      |
| Vote, comment, react, save shops, use collections | No                | No                     | Yes                        | Yes              | Yes                                                    |
| Submit a shop                                     | No                | No                     | Yes                        | Yes              | Yes                                                    |
| Read account lists or manage another account      | No                | No                     | No                         | No               | Role-protected operations only                         |
| Change role or account status                     | No                | No                     | No                         | No               | Role changes and account status only                   |
| Grant or change paid membership                   | No                | No                     | No                         | No               | No generic account API; trusted payment lifecycle only |

Authentication uses the Firebase identity token. The server resolves the database account by Firebase UID, rejects inactive accounts where applicable, and derives write ownership from that resolved account. Client-supplied user IDs do not establish identity or ownership. Profile reads and writes use explicit field allowlists. Membership entitlements are excluded from generic account APIs.

Account linking requires a verified Firebase email. An email already bound to another Firebase UID is not reassigned by a profile synchronization request.
