name := "stream-processor"
version := "0.2.0"
scalaVersion := "2.13.18"
scalacOptions ++= Seq("-deprecation", "-Xlint", "-Werror", "-release", "17")

libraryDependencies ++= Seq(
  "org.apache.pekko" %% "pekko-actor-typed" % "1.7.1",
  "org.apache.pekko" %% "pekko-stream" % "1.7.1",
  "org.apache.pekko" %% "pekko-connectors-kafka" % "1.2.0",
  "org.playframework" %% "play-json" % "3.0.6",
  "ch.qos.logback" % "logback-classic" % "1.6.10",
  "org.scalatest" %% "scalatest" % "3.2.20" % Test
)
// Versions without known vulnerabilities for what Kafka and play-json bring along.
dependencyOverrides ++= Seq(
  "at.yawk.lz4" % "lz4-java" % "1.15.0",
  "com.fasterxml.jackson.core" % "jackson-annotations" % "2.21",
  "com.fasterxml.jackson.core" % "jackson-core" % "2.21.10",
  "com.fasterxml.jackson.core" % "jackson-databind" % "2.21.10",
  "com.fasterxml.jackson.datatype" % "jackson-datatype-jdk8" % "2.21.10",
  "com.fasterxml.jackson.datatype" % "jackson-datatype-jsr310" % "2.21.10"
)

Compile / mainClass := Some("com.polymarket.stream.StreamProcessor")
assembly / mainClass := Some("com.polymarket.stream.StreamProcessor")
assembly / assemblyJarName := "stream-processor.jar"
assembly / test := (Test / test).value
assembly / assemblyMergeStrategy := {
  case PathList("META-INF", "services", _*)  => MergeStrategy.concat
  // Tells vulnerability scanners which libraries are inside.
  case PathList("META-INF", "maven", _*)     => MergeStrategy.first
  case PathList("META-INF", _*)              => MergeStrategy.discard
  case PathList("reference.conf")            => MergeStrategy.concat
  case PathList("version.conf")              => MergeStrategy.concat
  case path if path.endsWith("module-info.class") => MergeStrategy.discard
  case path => (assembly / assemblyMergeStrategy).value(path)
}
