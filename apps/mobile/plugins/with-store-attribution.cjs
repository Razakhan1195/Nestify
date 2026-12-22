// StoreKit sends aggregate attribution to the eligible ad network, never to JS.
function patch(source) {
  const key = "rezlee.storekit.registration.v1";
  if (source.includes(key)) return source;
  const launch = /return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/g;
  if (source.match(launch)?.length !== 1) throw Error("Check the iOS launch hook before building.");
  return (source.includes("import StoreKit\n") ? "" : "import StoreKit\n") +
    source.replace(launch, `if #available(iOS 15.4, *), !UserDefaults.standard.bool(forKey: "${key}") {
      SKAdNetwork.updatePostbackConversionValue(0) { error in
        if error == nil { UserDefaults.standard.set(true, forKey: "${key}") }
      }
    }
    $&`);
}
module.exports = config => {
  const { withAppDelegate } = require("expo/config-plugins");
  return withAppDelegate(config, mod => {
    if (mod.modResults.language !== "swift") throw Error("Expected a Swift app delegate.");
    mod.modResults.contents = patch(mod.modResults.contents);
    return mod;
  });
};
module.exports.patch = patch;
