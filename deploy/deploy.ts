import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployedDatabase = await deploy("EncryptedDatabase", {
    from: deployer,
    log: true,
  });

  console.log(`EncryptedDatabase contract: `, deployedDatabase.address);
};
export default func;
func.id = "deploy_encryptedDatabase"; // id required to prevent reexecution
func.tags = ["EncryptedDatabase"];
