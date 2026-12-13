require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name = "SynclineStorageSqlite"
  s.version = package["version"]
  s.summary = package["description"]
  s.homepage = package["homepage"]
  s.license = package["license"]
  s.author = "Syncline contributors"
  s.source = { :git => "https://github.com/Muneeb912-cmd/syncline.git", :tag => "v#{s.version}" }
  s.platforms = { :ios => min_ios_version_supported }
  s.source_files = "ios/**/*.{h,mm}"
  s.library = "sqlite3" # the one in iOS

  install_modules_dependencies(s)
end
