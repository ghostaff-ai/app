Pod::Spec.new do |s|
  s.name           = 'TabHold'
  s.version        = '1.0.0'
  s.summary        = 'A long press on a tab of the native tab bar'
  s.description    = 'A long press on a tab of the native tab bar, as an event with its label'
  s.license        = 'UNLICENSED'
  s.author         = 'Ghostaff'
  s.homepage       = 'https://ghostaff.ai'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
