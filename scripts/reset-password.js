// Forgot the desk password? `npm run reset-password` removes it and signs every device out. No restart needed.
require("../server/lib/auth").removePassword();
console.log("Password removed. Open the desk on this computer and set a new one in Settings → Data → Password.");
