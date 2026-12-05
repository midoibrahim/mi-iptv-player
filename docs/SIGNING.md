# Signing and installing the Samsung Tizen package

A Samsung TV only installs a `.wgt` that is signed with a certificate listing that TV. The build in
`dist/MIIPTVPlayer.wgt` is a plain zip with no signature inside, so it is a build artifact, not
something a TV will take. Signing is a one-time setup plus one command per build.

If you only want the commands: run `sign-tizen.bat <profile name> [TV_IP]` from the repository root.
It signs, and when you give it a TV IP it installs and launches too. The rest of this page is what
that script does and how to fix it when a step fails.

The script finds its tools the same way you would: `tizen` and `sdb` on PATH first, then the usual
Tizen Studio folders (`%TIZEN_HOME%`, `C:\tizen-studio`, `%USERPROFILE%\tizen-studio`,
`%LOCALAPPDATA%\Programs\TizenStudio`). It prints which one it picked and its version before it
does anything, so a wrong install is obvious in the first few lines.

---

## 1. One-time: a certificate profile for your TV

In Tizen Studio:

1. **Tools > Certificate Manager**.
2. Click **+**. Choose **Samsung**, then **TV**, then name the profile.
3. **Author certificate:** create a new one. This asks you to sign in with a Samsung Developers
   account, and it is the part that cannot be automated. Back up the `.p12` file it produces: every
   later update has to be signed with the same author certificate.
4. **Distributor certificate:** create a new one, privilege level **Public**, and add your TV's
   device ID (DUID). You can paste it or pick the connected TV from the list. Without the DUID the
   TV answers `Invalid certificate chain` and refuses the install.
5. **Finish**.

The DUID is on the TV under **Menu > Support > Contact Samsung > Unique Device ID**, or over the
connection with:

```bat
sdb shell 0 getduid
```

That command is unreliable on older TVs (it can answer with prose or nothing), so run it two or three
times until you get a bare token.

## 2. One-time: developer mode on the TV

1. **Home > Apps > App Settings**, type **12345** on the remote.
2. **Developer mode: On**, **Host PC IP** = your PC's LAN address, **OK**.
3. Restart the TV. The Apps panel shows **Develop Mode** when it took.

Then, in Tizen Studio: **Tools > Device Manager > Remote Device Manager > +**, add the TV by IP on
port **26101**, switch its connection on, and right-click it > **Permit to install applications**.
That step is what puts this PC's TV into your distributor certificate.

## 3. Sign a build

`tizen security-profiles list` prints the profile names this machine knows, which is the quickest way
to get the name exactly right.

The source that gets signed is the built app folder, `build/TizenPlayer`, which
`package-tizen.bat` produces. If it is missing, build first:

```bat
node tizen-build\build.mjs
```

Then sign it with your profile:

```bat
tizen build-web -- build\TizenPlayer
tizen package -t wgt -s <profile name> -- build\TizenPlayer\.buildResult
```

The signed package is `build\TizenPlayer\.buildResult\MIIPTVPlayer.wgt`. That is the file to install.

Signing a `.wgt` you downloaded instead of one you built follows the same idea: unzip it into a folder
so `config.xml` sits at the top, delete `author-signature.xml` and `signature1.xml` if they exist,
then run the two commands above against that folder.

## 4. Install and launch

```bat
sdb connect <TV_IP>:26101
sdb devices
tizen install -s <TV_IP>:26101 -n MIIPTVPlayer.wgt -- build\TizenPlayer\.buildResult
tizen run -s <TV_IP>:26101 -p MIIPTVPlay.MIIPTVPlayer
```

`MIIPTVPlay.MIIPTVPlayer` is the application ID from `tizen-build/config.xml`.

## 5. When it fails

| Message | What it means | Fix |
| --- | --- | --- |
| `Failed to push file: Wrong response command received: CLSE. Expected OKAY` | The TV closed the connection while the file was being pushed. In practice: the package is unsigned, or the sdb session is stale. | Sign the package (section 3). Then `sdb kill-server`, `sdb start-server`, `sdb connect <TV_IP>:26101`. |
| `Invalid certificate chain with certificate in signature.:<-3>` | Signed, but the distributor certificate does not list this TV. | Add the DUID in Certificate Manager, or right-click the TV in Device Manager > **Permit to install applications**, then re-sign. |
| `install failed[118, -12]` | The same certificate complaint, older Tizen Studio wording. | As above. |
| `sdb devices` shows nothing, or `offline` | Developer mode off, wrong Host PC IP, or a different network. | Section 2, then reconnect. |
| `tizen package` fails at once | The profile name is wrong or the profile has no distributor certificate. | Certificate Manager shows the exact profile names. |

Nothing in this list means the app itself is broken: every one of these is the TV refusing the
package before it runs.

## 6. USB sticks

A `.wgt` cannot be installed from a USB stick; Samsung's own FAQ says so. USB installation needs a
`.tmg` package plus a matching `.license` file, both produced by the USB Demo Packaging Tool in the
Samsung Seller Portal, and demo licences expire. For development, developer mode over sdb (above) is
the supported route.

Sources: [Samsung CLI guide](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html),
[TV device and developer mode](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html),
[certificate profiles](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html),
[installation FAQ](https://developer.samsung.com/smarttv/develop/faq/application-installation.html).
